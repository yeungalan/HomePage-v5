### AUTOMATE FIELD
Topic=Testing Post 2
PRIMARY_LANGUAGE=en
ID=react-getting-started
CREATED_DATE=2025-01-20T10:00:00Z
EDITED_DATE=2025-01-22T15:30:00Z
TAG=React, JavaScript, Frontend, Tutorial
CATEGORY=Web Development
CATEGORY_CAPTION=Building modern web applications with React
AI_SUMMARY=A test post that demonstrates the rich content the blog's Markdown renderer supports. It opens with interactive charts written as fenced chart blocks with a JSON body: line charts with optional smoothing and area fill, pie and donut charts, and a draggable 3D globe that draws routes between named points. Next come arrow graphs: sentences such as "A -> B -[label]-> C" in a fenced graph block become diagrams with labelled, thick, dotted or two-way arrows, rounded start and end boxes, decision diamonds and fan-out with "&", and inline code starting with "graph:" draws the arrows inside a sentence. The math section covers LaTeX rendered with KaTeX at build time: inline and display formulas, fenced math blocks, a Japanese grammar table, math inside lists, tables and headings, escaped dollar signs and errors for invalid formulas. It ends with blockquotes, icon callouts and an embedded photo.
### AUTOMATE FIELD END

# Testing Post 2
This is the starter

## Charts

Posts support interactive charts. Write a fenced code block tagged `chart`
with a JSON body and the renderer draws the graph. Hover a chart to inspect
values; click a line-chart legend item to toggle that series.

### Line chart

Provide shared `labels` for the x-axis and one or more `series`, each with its
own `values`. Optional `smooth` and `area` flags.

```chart
{
  "type": "line",
  "title": "Japanese Test Scores by Month",
  "xLabel": "Month",
  "yLabel": "Score",
  "labels": ["Jan", "Feb", "Mar", "Apr", "May", "Jun"],
  "series": [
    { "name": "Reading", "values": [55, 62, 70, 74, 81, 88] },
    { "name": "Listening", "values": [40, 58, 66, 79, 90, 100] },
    { "name": "Speaking", "values": [30, 38, 45, 52, 60, 65] }
  ],
  "smooth": true,
  "area": true
}
```

A series can instead be described as `{ "x": ..., "y": ... }` points:

```chart
{
  "type": "line",
  "title": "Daily Study Minutes",
  "yLabel": "Minutes",
  "series": [
    {
      "name": "Minutes",
      "color": "#10b981",
      "data": [
        { "x": "Mon", "y": 45 },
        { "x": "Tue", "y": 60 },
        { "x": "Wed", "y": 30 },
        { "x": "Thu", "y": 90 },
        { "x": "Fri", "y": 75 }
      ]
    }
  ]
}
```

### Pie chart

Use `slices`, each with a `label` and `value`. Add `"donut": true` for a donut
variant. Hover a slice (or its legend entry) to highlight it.

```chart
{
  "type": "pie",
  "title": "Final Exam Score Breakdown",
  "donut": true,
  "slices": [
    { "label": "Reading", "value": 66 },
    { "label": "Listening", "value": 15 },
    { "label": "Speaking", "value": 6.5 },
    { "label": "Kanji", "value": 12.5 }
  ]
}
```

### Map chart

Draw routes from Point A to Point B on a draggable 3D globe. List the `points`
(with `lat`/`lng`) and the `routes` between them; a route's `from`/`to` can
reference a point by `name` or carry inline coordinates. Set
`"autoRotate": false` to keep the globe still, and use the on-map button to
toggle rotation. The route line itself stays fixed.

```chart
{
  "type": "map",
  "title": "From Hong Kong to a New Life in Tokyo",
  "autoRotate": false,
  "points": [
    { "name": "Hong Kong", "lat": 22.3193, "lng": 114.1694 },
    { "name": "Taipei", "lat": 25.0330, "lng": 121.5654 },
    { "name": "Tokyo", "lat": 35.6762, "lng": 139.6503 }
  ],
  "routes": [
    { "from": "Hong Kong", "to": "Taipei", "label": "Diving trip" },
    { "from": "Taipei", "to": "Tokyo", "label": "Move to Japan" }
  ]
}
```

## Graphs

Draw a diagram by writing sentences with arrows. Put them in a fenced code
block tagged `graph`, one sentence per line. A name that comes up again is the
same box, so a later line can branch off an earlier one. Hover a box to light up
its links.

```graph
title: Getting a student visa
(Apply for the COE) -> Visa interview -[about 2 weeks]-> {Visa issued?}
{Visa issued?} -[yes]-> (Fly to Tokyo)
{Visa issued?} -[no]-> Apply for the COE
```

The arrow says which way a link points, and the sentence's order says what
comes first, so `Tokyo <- Osaka` keeps Tokyo on the left with the arrowhead on
it.

| Write | Draws |
| --- | --- |
| `A -> B` or `A → B` | an arrow to B |
| `A <- B` or `A ← B` | an arrow to A |
| `A <-> B` or `A ↔ B` | arrows both ways |
| `A -- B` | a plain line |
| `A ==> B` or `A ⇒ B` | a thick arrow |
| `A ..> B` or `A -.-> B` | a dotted arrow |
| `A -[text]-> B` or `A -->\|text\| B` | an arrow with a label |

Names can carry a shape: `Name` is a box, `(Name)` is a rounded start or end,
and `{Name?}` is a diamond for a decision. `A -> B & C` links A to both B and C.
Wrap a name in "double quotes" when it contains an arrow, and write `\n` for a
line break inside a box.

Graphs read left to right, and turn to top to bottom when the column is too
narrow for that, as on a phone. A `direction:` line fixes the direction: `LR`,
`RL`, `TB` or `BT`. Lines starting with `%%` are comments.

```graph
title: Home network
direction: TB
%% One sentence per link; "&" fans out.
Internet <-> Router
Router -> Switch
Switch -> NAS & Server & Wi-Fi AP
Server ==> Backup drive
NAS ..> Backup drive
```

Chinese and Japanese names wrap on their own:

```graph
羽田空港 -[京急線]-> 品川 -[山手線]-> 澀谷 -> (新居)
```

### Inside a sentence

Inline code that starts with `graph:` draws the arrows right in the paragraph.
On arrival day the route was `graph: (Haneda) -[Keikyu]-> Shinagawa -[Yamanote]-> (Shibuya)`,
and the paperwork after it went `graph: Residence card -> Ward office -> Bank & Phone`.
The same arrows work here: `graph: Tokyo <-> Osaka`, `graph: Plan ==> Do ..> Review`.

```markdown
On arrival day the route was `graph: (Haneda) -[Keikyu]-> Shinagawa -[Yamanote]-> (Shibuya)`.
```

## Math (LaTeX)

Posts render LaTeX with [KaTeX](https://katex.org/). There are three ways to
write it: `$…$` for inline math, `$$…$$` for a centred display block, and a
fenced ` ```math ` block when the source deserves its own lines. Everything is
typeset at build time, so no client-side script has to run for the formulas to
show up.

### Inline math

Wrap the expression in single dollar signs: Euler's identity, $e^{i\pi} + 1 = 0$,
flows with the surrounding sentence, and so do symbols such as $\alpha$,
$\Sigma$, $\sqrt{2}$, fractions like $\tfrac{3}{4}$ and comparisons such as
$0 < \varepsilon \ll 1$.

### Display math

Double dollar signs on their own lines centre the formula and give it room to
breathe:

$$
\int_{-\infty}^{\infty} e^{-x^{2}}\,dx = \sqrt{\pi}
$$

$$
\hat{f}(\xi) = \int_{-\infty}^{\infty} f(x)\, e^{-2\pi i x \xi}\,dx
$$

### Fenced math blocks

A fenced block tagged `math` is equivalent to `$$…$$` and keeps long derivations
readable in the source file:

```math
\begin{aligned}
(a + b)^2 &= a^2 + 2ab + b^2 \\
(a - b)^2 &= a^2 - 2ab + b^2 \\
(a + b)(a - b) &= a^2 - b^2
\end{aligned}
```

Environments such as `aligned`, `cases`, `matrix` and `array` all work:

```math
f(n) =
\begin{cases}
  n / 2 & \text{if } n \equiv 0 \pmod{2} \\
  3n + 1 & \text{if } n \equiv 1 \pmod{2}
\end{cases}
```

```math
A =
\begin{bmatrix}
  1 & 0 & 0 \\
  0 & \cos\theta & -\sin\theta \\
  0 & \sin\theta & \cos\theta
\end{bmatrix}
```

### Grammar brace (Japanese text)

`\text{}` accepts Japanese, and `\left. … \right\}` draws a one-sided brace,
which suits grammar tables. `\sout{}` strikes out the dropped kana:

```math
\left.
\begin{array}{l}
  \text{V て形} \\
  \text{V ない形　なくて} \\
  \text{い形容詞（\sout{い}）くて} \\
  \text{な形容詞（\sout{な}）で}
\end{array}
\right\}\text{、～}
```

```math
\left[
\begin{array}{l}
  \text{V て形} \\
  \text{V ない形　なくて} \\
  \text{い形容詞（\sout{い}）くて} \\
  \text{な形容詞（\sout{な}）で}
\end{array}
\right]\text{、～}
```
```math
\left[
\begin{array}{l}
  \text{V}_{\text{て形}} \\
  \text{V}_{\text{ない形}}\text{（}\cancel{\text{い}}\text{）くて} \\
  \text{形容詞}_{\text{い}}\text{（}\cancel{\text{い}}\text{）くて} \\
  \text{形容詞}_{\text{な}}\text{（}\cancel{\text{な}}\text{）で}
\end{array}
\right]\text{、～}
```

### Math inside other blocks

Formulas are allowed anywhere inline text is, including list items:

1. Arithmetic series: $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$
2. Geometric series: $\sum_{i=0}^{\infty} r^{i} = \frac{1}{1-r}$ for $|r| < 1$
3. Binomial coefficient: $\binom{n}{k} = \frac{n!}{k!\,(n-k)!}$

...and table cells:

| Notation | Meaning | Example |
| --- | --- | --- |
| $O(n)$ | Linear time | A single pass over $n$ items |
| $O(n \log n)$ | Linearithmic time | Comparison sorting |
| $\Theta(1)$ | Constant time | A hash lookup |

### Headings can hold math, like $a^2 + b^2 = c^2$

The table of contents on the right lists this section by the formula as it is
drawn, and the heading's anchor link is still derived from the plain source.

### Escaping dollar signs

A backslash keeps a dollar sign literal, so \$5 and \$10 stay plain text rather
than opening a formula. Inline code is never parsed as math either, so
`$not math$` renders verbatim. A formula KaTeX cannot parse is shown in red
where it sits instead of breaking the rest of the page.

## Quotes

Start a line with `>` to make a blockquote:

> Don't let anyone turn your sky into a ceiling.

Quotes can hold several paragraphs, **bold**, *italic*, `code` and links:

> The first paragraph of a longer quote.
>
> A second paragraph with **bold**, *italic*, `inline code` and a
> [link](https://katex.org/).

Put a MingCute icon at the start to turn a quote into a callout:

> <span data-icon="mingcute:bulb-line"></span> Tip: renew the My Number Card together with the residence card.

> <span data-icon="mingcute:warning-line"></span> Three wrong PIN entries lock the card.

Quotes can be nested, and can contain lists and math:

> Outer quote
>
> > Nested quote
>
> - A list item inside a quote
> - Inline math such as $e^{i\pi} + 1 = 0$ also works here

## Some photos
<iframe
  src="https://photos.alanyeung.co/share/iframe?id=DSC02207-1"
  height="500"
  className="w-full"
  allowTransparency
  sandbox="allow-scripts allow-same-origin allow-popups"
/>
