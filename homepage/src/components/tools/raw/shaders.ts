/**
 * GLSL for the RAW editor's WebGL 2 pipeline (see renderer.ts).
 *
 * The image arrives as linear sRGB (LibRaw output with gamma 1/1, camera white
 * balance, no auto-brightening) and is kept in a half-float texture with
 * mipmaps. The develop shader runs per output pixel:
 *
 *   view → crop → sample → white balance → exposure → dehaze
 *   → profile look table (HSV, linear ProPhoto)
 *   → tone (whites/blacks, shadows/highlights, highlight roll-off, contrast,
 *     clarity) on luminance → profile RGB table → vibrance/saturation/HSL
 *   → curves → vignette → sRGB
 *
 * The two profile tables come from Adobe XMP looks (adobeTables.ts) and sit
 * where Adobe's DNG SDK applies them: the HSV look table after exposure and
 * before the tone curve, the RGB table after it.
 *
 * Tone is applied to luminance and carried to the colour as a ratio, so hues
 * hold; colours pushed past white are desaturated towards it instead of
 * clipping per channel.
 */

export const FULLSCREEN_VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`

/** 16-bit integer RGB from LibRaw → normalised floats (for mipmapping). */
export const CONVERT_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp usampler2D;
uniform usampler2D uSource;
out vec4 outColor;
void main() {
  uvec4 texel = texelFetch(uSource, ivec2(gl_FragCoord.xy), 0);
  outColor = vec4(vec3(texel.rgb) / 65535.0, 1.0);
}
`

export const DEVELOP_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler3D;

uniform sampler2D uImage;
uniform sampler2D uCurve;
uniform vec2 uImageSize;

// Output pixel → crop space (0–1 across the crop), then crop → image.
uniform vec2 uOutSize;
uniform bool uFlipY;
uniform vec2 uViewOrigin;
uniform vec2 uViewScale;
uniform vec2 uCropCenter;
uniform vec2 uCropHalf;
uniform mat2 uCropRotation;
uniform float uCropAspect;

uniform vec3 uWbGain;
uniform float uExposure;
uniform float uContrast;
uniform float uHighlights;
uniform float uShadows;
uniform float uWhites;
uniform float uBlacks;
uniform float uClarity;
uniform float uDehaze;
uniform float uVibrance;
uniform float uSaturation;
uniform float uHue[8];
uniform float uSat[8];
uniform float uLum[8];
uniform bool uCurveOn;
uniform vec4 uVignette;
uniform float uBlurLod;
uniform int uClipWarning;

// Profile look table: HSV deltas (hue shift °, saturation scale, value scale),
// texel (saturation, hue, value).
uniform sampler3D uLookTable;
uniform bool uLookOn;
uniform ivec3 uLookDims;
uniform bool uLookSrgb;
uniform float uLookAmount;
uniform mat3 uToProPhoto;
uniform mat3 uFromProPhoto;

// Profile RGB table: texel (blue, green, red) holds the output RGB.
uniform sampler3D uRgbTable;
uniform bool uRgbOn;
uniform int uRgbDivisions;
uniform mat3 uRgbToTable;
uniform mat3 uRgbFromTable;
uniform int uRgbGamma;
uniform bool uRgbExtend;
uniform float uRgbAmount;

out vec4 outColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const float CENTERS[9] = float[9](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 270.0, 300.0, 360.0);

vec3 encodeSrgb(vec3 c) {
  c = max(c, 0.0);
  return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float encodeSrgb(float c) {
  c = max(c, 0.0);
  return c <= 0.0031308 ? 12.92 * c : 1.055 * pow(c, 1.0 / 2.4) - 0.055;
}
float decodeSrgb(float c) {
  return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
}
vec3 decodeSrgb(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

// Scene luminance → display luminance (still linear).
float toneLuminance(float y) {
  float whitePoint = exp2(-uWhites);
  float blackPoint = -uBlacks * 0.02;
  y = (y - blackPoint) / (whitePoint - blackPoint);
  if (y <= 0.0) return 0.0;
  float e = log2(y / 0.18);
  // Bell-shaped weights over the shadows and the highlights (and the headroom
  // above white), wide enough that the curve stays monotonic at ±100.
  float shadowWeight = smoothstep(-7.0, -3.5, e) * (1.0 - smoothstep(-3.0, 0.0, e));
  float highlightWeight = smoothstep(0.0, 3.0, e);
  e += uShadows * 1.2 * shadowWeight + uHighlights * 1.3 * highlightWeight;
  y = 0.18 * exp2(e);
  // Identity below the knee, then a smooth roll-off towards white.
  const float knee = 0.75;
  if (y > knee) y = knee + (1.0 - knee) * (1.0 - exp(-(y - knee) / (1.0 - knee)));
  return y;
}

float contrastCurve(float g) {
  g = clamp(g, 0.0, 1.0);
  if (uContrast >= 0.0) return mix(g, g * g * (3.0 - 2.0 * g), uContrast * 0.85);
  return mix(g, 0.5 - sin(asin(1.0 - 2.0 * g) / 3.0), -uContrast * 0.85);
}

vec3 rgbToHsl(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float l = (mx + mn) * 0.5;
  float d = mx - mn;
  if (d < 1e-5) return vec3(0.0, 0.0, l);
  float s = l > 0.5 ? d / (2.0 - mx - mn) : d / (mx + mn);
  float h;
  if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
  else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
  else h = (c.r - c.g) / d + 4.0;
  return vec3(h / 6.0, s, l);
}
float hueToRgb(float p, float q, float t) {
  t = fract(t);
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}
vec3 hslToRgb(vec3 hsl) {
  if (hsl.y <= 0.0) return vec3(hsl.z);
  float q = hsl.z < 0.5 ? hsl.z * (1.0 + hsl.y) : hsl.z + hsl.y - hsl.z * hsl.y;
  float p = 2.0 * hsl.z - q;
  return vec3(hueToRgb(p, q, hsl.x + 1.0 / 3.0), hueToRgb(p, q, hsl.x), hueToRgb(p, q, hsl.x - 1.0 / 3.0));
}

vec3 rgbToHsv6(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float d = mx - mn;
  float h = 0.0;
  if (d > 0.0) {
    if (mx == c.r) h = (c.g - c.b) / d;
    else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    if (h < 0.0) h += 6.0;
  }
  return vec3(h, mx > 0.0 ? d / mx : 0.0, mx);
}
vec3 hsv6ToRgb(vec3 hsv) {
  float h = mod(hsv.x, 6.0);
  float s = hsv.y;
  float v = hsv.z;
  float i = floor(h);
  float f = h - i;
  float p = v * (1.0 - s);
  float q = v * (1.0 - s * f);
  float t = v * (1.0 - s * (1.0 - f));
  if (i < 1.0) return vec3(v, t, p);
  if (i < 2.0) return vec3(q, v, p);
  if (i < 3.0) return vec3(p, v, t);
  if (i < 4.0) return vec3(p, q, v);
  if (i < 5.0) return vec3(t, p, v);
  return vec3(v, p, q);
}

vec3 lookEntry(int s, int h, int v) {
  return texelFetch(uLookTable, ivec3(s, h, v), 0).xyz;
}

// Adobe look table: interpolate the deltas at the pixel's hue (wrapping),
// saturation and value, then shift and scale it in HSV.
vec3 applyLook(vec3 linear) {
  vec3 hsv = rgbToHsv6(max(uToProPhoto * max(linear, 0.0), 0.0));
  int hueN = uLookDims.x;
  int satN = uLookDims.y;
  int valN = uLookDims.z;
  float v = hsv.z;
  float vClamped = min(v, 1.0);
  float vIndex = (valN > 1 && uLookSrgb) ? encodeSrgb(vClamped) : vClamped;

  float hScaled = hueN < 2 ? 0.0 : hsv.x * float(hueN) / 6.0;
  int h0 = int(hScaled);
  int h1 = h0 + 1;
  if (h0 >= hueN - 1) { h0 = hueN - 1; h1 = 0; }
  float hf = hScaled - float(h0);
  int s0 = 0;
  float sf = 0.0;
  if (satN > 1) {
    float sScaled = hsv.y * float(satN - 1);
    s0 = min(int(sScaled), satN - 2);
    sf = sScaled - float(s0);
  }
  int s1 = min(s0 + 1, satN - 1);
  int v0 = 0;
  float vf = 0.0;
  if (valN > 1) {
    float vScaled = vIndex * float(valN - 1);
    v0 = min(int(vScaled), valN - 2);
    vf = vScaled - float(v0);
  }
  int v1 = min(v0 + 1, valN - 1);
  vec3 low = mix(mix(lookEntry(s0, h0, v0), lookEntry(s0, h1, v0), hf), mix(lookEntry(s0, h0, v1), lookEntry(s0, h1, v1), hf), vf);
  vec3 high = mix(mix(lookEntry(s1, h0, v0), lookEntry(s1, h1, v0), hf), mix(lookEntry(s1, h0, v1), lookEntry(s1, h1, v1), hf), vf);
  vec3 delta = mix(low, high, sf);

  float hueShift = delta.x * uLookAmount;
  float satScale = 1.0 + (delta.y - 1.0) * uLookAmount;
  float valScale = 1.0 + (delta.z - 1.0) * uLookAmount;
  float h = hsv.x + hueShift * (6.0 / 360.0);
  float s = min(hsv.y * satScale, 1.0);
  float vScaledOut = clamp(vIndex * valScale, 0.0, 1.0);
  float vNew = (valN > 1 && uLookSrgb) ? decodeSrgb(vScaledOut) : vScaledOut;
  // Values above white keep their headroom: scale them like white.
  float vOut = vClamped > 1e-6 ? v * (vNew / vClamped) : vNew;
  return uFromProPhoto * hsv6ToRgb(vec3(h, s, vOut));
}

float encodeTableGamma(float x) {
  if (uRgbGamma == 1) return encodeSrgb(x);
  if (uRgbGamma == 2) return pow(x, 1.0 / 1.8);
  if (uRgbGamma == 3) return pow(x, 1.0 / 2.2);
  if (uRgbGamma == 4) return x < 0.0180539685 ? 4.5 * x : 1.0992968268 * pow(x, 0.45) - 0.0992968268;
  return x;
}
float decodeTableGamma(float x) {
  if (uRgbGamma == 1) return decodeSrgb(x);
  if (uRgbGamma == 2) return pow(x, 1.8);
  if (uRgbGamma == 3) return pow(x, 2.2);
  if (uRgbGamma == 4) return x < 0.0812428583 ? x / 4.5 : pow((x + 0.0992968268) / 1.0992968268, 1.0 / 0.45);
  return x;
}

vec3 rgbEntry(ivec3 i) {
  return texelFetch(uRgbTable, ivec3(i.z, i.y, i.x), 0).rgb;
}

// Adobe RGB table: tetrahedral interpolation in the table's own colour space.
vec3 applyRgbTable(vec3 linear) {
  vec3 t = uRgbToTable * linear;
  vec3 clipped = clamp(t, 0.0, 1.0);
  vec3 lost = uRgbExtend ? t - clipped : vec3(0.0);
  vec3 e = vec3(encodeTableGamma(clipped.r), encodeTableGamma(clipped.g), encodeTableGamma(clipped.b));
  vec3 scaled = e * float(uRgbDivisions - 1);
  ivec3 i = min(ivec3(scaled), ivec3(uRgbDivisions - 2));
  vec3 f = scaled - vec3(i);
  vec3 c000 = rgbEntry(i);
  vec3 c111 = rgbEntry(i + ivec3(1, 1, 1));
  vec3 result;
  if (f.g >= f.r) {
    if (f.b >= f.g) {
      result = (1.0 - f.b) * c000 + (f.b - f.g) * rgbEntry(i + ivec3(0, 0, 1)) + (f.g - f.r) * rgbEntry(i + ivec3(0, 1, 1)) + f.r * c111;
    } else if (f.b >= f.r) {
      result = (1.0 - f.g) * c000 + (f.g - f.b) * rgbEntry(i + ivec3(0, 1, 0)) + (f.b - f.r) * rgbEntry(i + ivec3(0, 1, 1)) + f.r * c111;
    } else {
      result = (1.0 - f.g) * c000 + (f.g - f.r) * rgbEntry(i + ivec3(0, 1, 0)) + (f.r - f.b) * rgbEntry(i + ivec3(1, 1, 0)) + f.b * c111;
    }
  } else {
    if (f.b >= f.r) {
      result = (1.0 - f.b) * c000 + (f.b - f.r) * rgbEntry(i + ivec3(0, 0, 1)) + (f.r - f.g) * rgbEntry(i + ivec3(1, 0, 1)) + f.g * c111;
    } else if (f.b >= f.g) {
      result = (1.0 - f.r) * c000 + (f.r - f.b) * rgbEntry(i + ivec3(1, 0, 0)) + (f.b - f.g) * rgbEntry(i + ivec3(1, 0, 1)) + f.g * c111;
    } else {
      result = (1.0 - f.r) * c000 + (f.r - f.g) * rgbEntry(i + ivec3(1, 0, 0)) + (f.g - f.b) * rgbEntry(i + ivec3(1, 1, 0)) + f.b * c111;
    }
  }
  vec3 mixed = clamp(e + uRgbAmount * (result - e), 0.0, 1.0);
  vec3 decoded = vec3(decodeTableGamma(mixed.r), decodeTableGamma(mixed.g), decodeTableGamma(mixed.b)) + lost;
  return uRgbFromTable * decoded;
}

float curve(int channel, float x) {
  float f = clamp(x, 0.0, 1.0) * 1023.0;
  int i = int(floor(f));
  int j = min(i + 1, 1023);
  float a = texelFetch(uCurve, ivec2(i, 0), 0)[channel];
  float b = texelFetch(uCurve, ivec2(j, 0), 0)[channel];
  return mix(a, b, f - float(i));
}

// A soft blur from a coarse mip level (a small tent of taps hides its blocks).
vec3 blurred(vec2 uv) {
  vec2 texel = exp2(uBlurLod) / uImageSize;
  vec3 sum = textureLod(uImage, uv, uBlurLod).rgb * 4.0;
  sum += textureLod(uImage, uv + vec2(texel.x, 0.0), uBlurLod).rgb * 2.0;
  sum += textureLod(uImage, uv - vec2(texel.x, 0.0), uBlurLod).rgb * 2.0;
  sum += textureLod(uImage, uv + vec2(0.0, texel.y), uBlurLod).rgb * 2.0;
  sum += textureLod(uImage, uv - vec2(0.0, texel.y), uBlurLod).rgb * 2.0;
  sum += textureLod(uImage, uv + texel, uBlurLod).rgb;
  sum += textureLod(uImage, uv - texel, uBlurLod).rgb;
  sum += textureLod(uImage, uv + vec2(texel.x, -texel.y), uBlurLod).rgb;
  sum += textureLod(uImage, uv + vec2(-texel.x, texel.y), uBlurLod).rgb;
  return sum / 16.0;
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, uFlipY ? uOutSize.y - gl_FragCoord.y : gl_FragCoord.y);
  vec2 cropUv = uViewOrigin + pixel * uViewScale;
  if (any(lessThan(cropUv, vec2(0.0))) || any(greaterThan(cropUv, vec2(1.0)))) {
    outColor = vec4(0.0);
    return;
  }
  vec2 imagePx = uCropCenter * uImageSize + uCropRotation * ((cropUv - 0.5) * 2.0 * uCropHalf);
  vec2 uv = imagePx / uImageSize;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec3 c = texture(uImage, uv).rgb * uWbGain * uExposure;

  bool needsBlur = uClarity != 0.0 || uDehaze != 0.0;
  vec3 blur = needsBlur ? blurred(uv) * uWbGain * uExposure : vec3(0.0);

  // Dehaze: remove (or add) a veil estimated from the local dark channel.
  if (uDehaze > 0.0) {
    float haze = clamp(min(blur.r, min(blur.g, blur.b)), 0.0, 1.0) * uDehaze * 0.9;
    float transmission = max(1.0 - haze, 0.1);
    c = (c - haze) / transmission;
    blur = (blur - haze) / transmission;
  } else if (uDehaze < 0.0) {
    float veil = dot(blur, LUMA) * 0.6 + 0.25;
    c = mix(c, vec3(veil), -uDehaze * 0.5);
    blur = mix(blur, vec3(veil), -uDehaze * 0.5);
  }

  if (uLookOn) c = applyLook(c);

  float y = max(dot(c, LUMA), 0.0);
  float g = contrastCurve(encodeSrgb(toneLuminance(y)));
  if (uClarity != 0.0) {
    float gBlur = contrastCurve(encodeSrgb(toneLuminance(max(dot(blur, LUMA), 0.0))));
    float midtones = 1.0 - pow(abs(2.0 * g - 1.0), 2.0);
    g = clamp(g + uClarity * 0.8 * (g - gBlur) * midtones, 0.0, 1.0);
  }
  float yOut = decodeSrgb(g);
  c = y > 1e-6 ? max(c, 0.0) * (yOut / y) : vec3(yOut);
  float peak = max(c.r, max(c.g, c.b));
  if (peak > 1.0) c = yOut + (c - yOut) * ((1.0 - yOut) / max(peak - yOut, 1e-6));
  if (uRgbOn) c = max(applyRgbTable(c), 0.0);

  vec3 s = encodeSrgb(c);

  // Saturation, vibrance and the colour mixer, in HSL on sRGB values.
  vec3 hsl = rgbToHsl(clamp(s, 0.0, 1.0));
  float hueDeg = hsl.x * 360.0;
  float dHue = 0.0;
  float dSat = 0.0;
  float dLum = 0.0;
  for (int i = 0; i < 8; i++) {
    if (hueDeg >= CENTERS[i] && hueDeg < CENTERS[i + 1]) {
      int j = (i + 1) % 8;
      float t = smoothstep(0.0, 1.0, (hueDeg - CENTERS[i]) / (CENTERS[i + 1] - CENTERS[i]));
      dHue = mix(uHue[i], uHue[j], t);
      dSat = mix(uSat[i], uSat[j], t);
      dLum = mix(uLum[i], uLum[j], t);
    }
  }
  hsl.x = fract(hsl.x + dHue * 30.0 / 360.0);
  float sat = hsl.y;
  sat *= 1.0 + uVibrance * (1.0 - sat) * (uVibrance > 0.0 ? 1.2 : 1.0);
  sat *= 1.0 + uSaturation;
  sat *= 1.0 + dSat;
  float chroma = hsl.y;
  hsl.y = clamp(sat, 0.0, 1.0);
  hsl.z = clamp(hsl.z + dLum * 0.25 * chroma * (1.0 - abs(2.0 * hsl.z - 1.0) * 0.5), 0.0, 1.0);
  s = hslToRgb(hsl);

  if (uCurveOn) {
    s = vec3(curve(3, s.r), curve(3, s.g), curve(3, s.b));
    s = vec3(curve(0, s.r), curve(1, s.g), curve(2, s.b));
  }

  // Post-crop vignette: an ellipse fitted to the crop; roundness > 0 turns it
  // into a circle, < 0 into a rounded rectangle. A higher midpoint keeps it
  // closer to the corners.
  if (uVignette.x != 0.0) {
    vec2 d = (cropUv - 0.5) * 2.0;
    vec2 toCircle = uCropAspect >= 1.0 ? vec2(1.0, 1.0 / uCropAspect) : vec2(uCropAspect, 1.0);
    vec2 q = uVignette.w > 0.0 ? d * mix(vec2(1.0), toCircle, uVignette.w) : d;
    float p = uVignette.w < 0.0 ? 2.0 - uVignette.w * 8.0 : 2.0;
    float r = pow(pow(abs(q.x), p) + pow(abs(q.y), p), 1.0 / p);
    float start = mix(0.3, 1.3, uVignette.y);
    float width = 0.05 + uVignette.z * 0.9;
    float v = smoothstep(start - width * 0.5, start + width * 0.5, r);
    s = uVignette.x < 0.0 ? s * (1.0 + uVignette.x * v) : mix(s, vec3(1.0), uVignette.x * v);
  }

  s = clamp(s, 0.0, 1.0);
  if ((uClipWarning & 1) != 0 && max(s.r, max(s.g, s.b)) >= 0.999) s = vec3(1.0, 0.0, 0.0);
  if ((uClipWarning & 2) != 0 && max(s.r, max(s.g, s.b)) <= 0.002) s = vec3(0.0, 0.35, 1.0);
  outColor = vec4(s, 1.0);
}
`
