/**
 * WebGL 2 renderer for the RAW editor. The decoded image lives on the GPU as a
 * half-float texture with mipmaps (smooth zoomed-out previews and a cheap blur
 * for clarity and dehaze); every slider change re-runs one fragment shader
 * over the visible pixels. Exports render the same shader at full size into a
 * framebuffer and read it back.
 */

import type { Crop } from './develop'
import { GAMMA_CODES, tableSpaceMatrices, type LookTable, type RgbTable } from './adobeTables'
import { LUT_SIZE } from './color'
import { CONVERT_FRAGMENT, DEVELOP_FRAGMENT, FULLSCREEN_VERTEX } from './shaders'

export interface DevelopUniforms {
  wbGain: [number, number, number]
  /** Linear multiplier: baseline exposure and the Exposure slider. */
  exposure: number
  /** The −100…100 sliders, as −1…1. */
  contrast: number
  highlights: number
  shadows: number
  whites: number
  blacks: number
  clarity: number
  dehaze: number
  vibrance: number
  saturation: number
  hue: number[]
  sat: number[]
  lum: number[]
  curveOn: boolean
  /** Amount (−1…1), midpoint (0…1), feather (0…1), roundness (−1…1). */
  vignette: [number, number, number, number]
  crop: Crop
  /** Bit 1: highlight clipping, bit 2: shadow clipping. */
  clipWarning: number
  /** Strength of the profile's look and RGB tables (0 = off, 1 = as designed, up to 2). */
  profileAmount: number
}

/** Where the output pixels look: the crop-space point at the output's top-left, and crop units per pixel. */
export interface ViewMapping {
  origin: [number, number]
  scale: [number, number]
}

export class WebGLUnavailableError extends Error {}

const compile = (gl: WebGL2RenderingContext, type: number, source: string) => {
  const shader = gl.createShader(type)!
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(`Shader compile failed: ${log}`)
  }
  return shader
}

const link = (gl: WebGL2RenderingContext, fragment: string) => {
  const program = gl.createProgram()!
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, FULLSCREEN_VERTEX))
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment))
  gl.bindAttribLocation(program, 0, 'aPosition')
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Program link failed: ${gl.getProgramInfoLog(program)}`)
  }
  const uniforms = new Map<string, WebGLUniformLocation | null>()
  return {
    program,
    uniform: (name: string) => {
      if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(program, name))
      return uniforms.get(name) ?? null
    },
  }
}

export class RawRenderer {
  readonly gl: WebGL2RenderingContext
  readonly maxTextureSize: number
  width = 0
  height = 0

  private develop: ReturnType<typeof link>
  private convert: ReturnType<typeof link>
  private quad: WebGLVertexArrayObject
  private image: WebGLTexture | null = null
  private curve: WebGLTexture
  private lookTexture: WebGLTexture
  private rgbTexture: WebGLTexture
  private look: LookTable | null = null
  private rgb: RgbTable | null = null
  private readonly proPhoto = tableSpaceMatrices('ProPhoto')
  private rgbSpace = tableSpaceMatrices('sRGB')

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    })
    if (!gl) throw new WebGLUnavailableError('WebGL 2 is not available')
    // Rendering into half-float textures (to build the mip chain).
    if (!gl.getExtension('EXT_color_buffer_float')) throw new WebGLUnavailableError('EXT_color_buffer_float is not available')
    this.gl = gl
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE)

    this.develop = link(gl, DEVELOP_FRAGMENT)
    this.convert = link(gl, CONVERT_FRAGMENT)

    this.quad = gl.createVertexArray()!
    gl.bindVertexArray(this.quad)
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

    this.curve = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.curve)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, LUT_SIZE, 1, 0, gl.RGBA, gl.FLOAT, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)

    // Profile tables live on texture units 2 and 3. They always hold a 3D
    // texture (a 1×1×1 placeholder when unused): WebGL refuses to draw when a
    // sampler3D's unit has no 3D texture.
    this.lookTexture = this.create3D(1, 1, 1, new Float32Array(4))
    this.rgbTexture = this.create3D(1, 1, 1, new Float32Array(4))
  }

  private create3D(width: number, height: number, depth: number, data: Float32Array, texture?: WebGLTexture) {
    const gl = this.gl
    const target = texture ?? gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_3D, target)
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA32F, width, height, depth, 0, gl.RGBA, gl.FLOAT, data)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    return target
  }

  /** The profile's HSV look table, or null for none. */
  setLookTable(table: LookTable | null) {
    this.look = table
    if (table) this.create3D(table.satDivisions, table.hueDivisions, table.valDivisions, table.data, this.lookTexture)
  }

  /** The profile's RGB table, or null for none. */
  setRgbTable(table: RgbTable | null) {
    this.rgb = table
    if (table) {
      this.create3D(table.divisions, table.divisions, table.divisions, table.data, this.rgbTexture)
      this.rgbSpace = tableSpaceMatrices(table.primaries)
    }
  }

  /** Upload LibRaw's 16-bit RGB pixels (rows top to bottom). */
  setImage(data: Uint16Array, width: number, height: number) {
    const gl = this.gl
    if (this.image) gl.deleteTexture(this.image)

    const source = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, source)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB16UI, width, height, 0, gl.RGB_INTEGER, gl.UNSIGNED_SHORT, data)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)

    const levels = Math.floor(Math.log2(Math.max(width, height))) + 1
    const image = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, image)
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA16F, width, height)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

    const framebuffer = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image, 0)
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new WebGLUnavailableError('Cannot render into a half-float texture')
    }
    gl.viewport(0, 0, width, height)
    gl.useProgram(this.convert.program)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, source)
    gl.uniform1i(this.convert.uniform('uSource'), 0)
    gl.bindVertexArray(this.quad)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.deleteFramebuffer(framebuffer)
    gl.deleteTexture(source)

    gl.bindTexture(gl.TEXTURE_2D, image)
    gl.generateMipmap(gl.TEXTURE_2D)
    this.image = image
    this.width = width
    this.height = height
  }

  setCurve(lut: Float32Array) {
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, this.curve)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LUT_SIZE, 1, gl.RGBA, gl.FLOAT, lut)
  }

  /** The crop's size in image pixels. */
  cropSize(crop: Crop): [number, number] {
    return [Math.max(1, (crop.right - crop.left) * this.width), Math.max(1, (crop.bottom - crop.top) * this.height)]
  }

  private draw(width: number, height: number, flipY: boolean, view: ViewMapping, u: DevelopUniforms, bands = 1) {
    const gl = this.gl
    const p = this.develop
    gl.viewport(0, 0, width, height)
    gl.useProgram(p.program)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.image)
    gl.uniform1i(p.uniform('uImage'), 0)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.curve)
    gl.uniform1i(p.uniform('uCurve'), 1)

    const [cropW, cropH] = this.cropSize(u.crop)
    const angle = (u.crop.angle * Math.PI) / 180
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    gl.uniform2f(p.uniform('uImageSize'), this.width, this.height)
    gl.uniform2f(p.uniform('uOutSize'), width, height)
    gl.uniform1i(p.uniform('uFlipY'), flipY ? 1 : 0)
    gl.uniform2f(p.uniform('uViewOrigin'), view.origin[0], view.origin[1])
    gl.uniform2f(p.uniform('uViewScale'), view.scale[0], view.scale[1])
    gl.uniform2f(p.uniform('uCropCenter'), (u.crop.left + u.crop.right) / 2, (u.crop.top + u.crop.bottom) / 2)
    gl.uniform2f(p.uniform('uCropHalf'), cropW / 2, cropH / 2)
    // Output → image: undo the clockwise straighten rotation (y points down).
    gl.uniformMatrix2fv(p.uniform('uCropRotation'), false, [cos, -sin, sin, cos])
    gl.uniform1f(p.uniform('uCropAspect'), cropW / cropH)

    gl.uniform3fv(p.uniform('uWbGain'), u.wbGain)
    gl.uniform1f(p.uniform('uExposure'), u.exposure)
    gl.uniform1f(p.uniform('uContrast'), u.contrast)
    gl.uniform1f(p.uniform('uHighlights'), u.highlights)
    gl.uniform1f(p.uniform('uShadows'), u.shadows)
    gl.uniform1f(p.uniform('uWhites'), u.whites)
    gl.uniform1f(p.uniform('uBlacks'), u.blacks)
    gl.uniform1f(p.uniform('uClarity'), u.clarity)
    gl.uniform1f(p.uniform('uDehaze'), u.dehaze)
    gl.uniform1f(p.uniform('uVibrance'), u.vibrance)
    gl.uniform1f(p.uniform('uSaturation'), u.saturation)
    gl.uniform1fv(p.uniform('uHue[0]'), u.hue)
    gl.uniform1fv(p.uniform('uSat[0]'), u.sat)
    gl.uniform1fv(p.uniform('uLum[0]'), u.lum)
    gl.uniform1i(p.uniform('uCurveOn'), u.curveOn ? 1 : 0)
    gl.uniform4fv(p.uniform('uVignette'), u.vignette)
    gl.uniform1f(p.uniform('uBlurLod'), Math.max(0, Math.log2(Math.max(this.width, this.height) / 96)))
    gl.uniform1i(p.uniform('uClipWarning'), u.clipWarning)

    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_3D, this.lookTexture)
    gl.uniform1i(p.uniform('uLookTable'), 2)
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_3D, this.rgbTexture)
    gl.uniform1i(p.uniform('uRgbTable'), 3)
    const look = this.look
    gl.uniform1i(p.uniform('uLookOn'), look && u.profileAmount > 0 ? 1 : 0)
    if (look) {
      gl.uniform3i(p.uniform('uLookDims'), look.hueDivisions, look.satDivisions, look.valDivisions)
      gl.uniform1i(p.uniform('uLookSrgb'), look.srgbValue ? 1 : 0)
      gl.uniform1f(p.uniform('uLookAmount'), u.profileAmount)
      gl.uniformMatrix3fv(p.uniform('uToProPhoto'), false, this.proPhoto.toTable)
      gl.uniformMatrix3fv(p.uniform('uFromProPhoto'), false, this.proPhoto.fromTable)
    }
    const rgb = this.rgb
    gl.uniform1i(p.uniform('uRgbOn'), rgb && u.profileAmount > 0 ? 1 : 0)
    if (rgb) {
      gl.uniform1i(p.uniform('uRgbDivisions'), rgb.divisions)
      gl.uniformMatrix3fv(p.uniform('uRgbToTable'), false, this.rgbSpace.toTable)
      gl.uniformMatrix3fv(p.uniform('uRgbFromTable'), false, this.rgbSpace.fromTable)
      gl.uniform1i(p.uniform('uRgbGamma'), GAMMA_CODES[rgb.gamma])
      gl.uniform1i(p.uniform('uRgbExtend'), rgb.gamutExtend ? 1 : 0)
      gl.uniform1f(p.uniform('uRgbAmount'), u.profileAmount)
    }

    gl.bindVertexArray(this.quad)
    if (bands <= 1) {
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      return
    }
    // Large exports draw in bands so no single draw call runs long enough to
    // trip the GPU watchdog.
    gl.enable(gl.SCISSOR_TEST)
    const step = Math.ceil(height / bands)
    for (let y = 0; y < height; y += step) {
      gl.scissor(0, y, width, Math.min(step, height - y))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    gl.disable(gl.SCISSOR_TEST)
  }

  /** Draw to the canvas (its drawing buffer must already have the right size). */
  render(view: ViewMapping, u: DevelopUniforms) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    if (!this.image) return
    this.draw(gl.drawingBufferWidth, gl.drawingBufferHeight, true, view, u)
  }

  /**
   * Render the whole crop at `width` × `height` and return RGBA bytes, rows top
   * to bottom.
   */
  renderPixels(width: number, height: number, u: DevelopUniforms): Uint8Array {
    const gl = this.gl
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height)
    const framebuffer = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    try {
      // Unflipped: framebuffer row 0 is the top of the image, which is also
      // what readPixels returns first.
      const view: ViewMapping = { origin: [0, 0], scale: [1 / width, 1 / height] }
      this.draw(width, height, false, view, u, Math.ceil((width * height) / 4_000_000))
      const pixels = new Uint8Array(width * height * 4)
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      return pixels
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.deleteFramebuffer(framebuffer)
      gl.deleteTexture(texture)
    }
  }

  dispose() {
    const gl = this.gl
    if (this.image) gl.deleteTexture(this.image)
    gl.deleteTexture(this.curve)
    gl.deleteTexture(this.lookTexture)
    gl.deleteTexture(this.rgbTexture)
    gl.deleteProgram(this.develop.program)
    gl.deleteProgram(this.convert.program)
    this.image = null
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
