// Common artwork for downloadable, offline research figures. All lengths are pixels.
export const FONT = '"Public Sans Variable", Arial, sans-serif';
export const COLOURS = {
  background: '#ffffff',
  panel: '#f2f6f9',
  panelAlt: '#ffffff',
  line: '#d8e1e8',
  text: '#162635',
  muted: '#536475',
  accent: '#096b64',
  highlight: '#7e5c07',
  noResult: '#9ba8b1',
};

export function setFont(ctx, size, weight = 400) {
  ctx.font = weight + ' ' + size + 'px ' + FONT;
}

export function dot(ctx, x, y, colour, radius = 7) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

// Use the same 4 / 7 / 10 seats as the mark in parliament.svg.
export function drawWordmark(ctx, right, baseline) {
  ctx.save();
  setFont(ctx, 28, 760);
  ctx.textAlign = 'right';
  ctx.fillStyle = COLOURS.text;
  ctx.fillText('GennyTracks', right, baseline);
  const middle = right - ctx.measureText('GennyTracks').width - 37;
  const palette = ['#e83752', '#f6a122', '#15978e', '#2874cf'];
  ['0023', '0001233', '0000122333'].forEach((row, i) => {
    const radius = 8 * (i + 1);
    [...row].forEach((index, j) => {
      const angle = Math.PI * j / (row.length - 1);
      dot(ctx, middle - radius * Math.cos(angle), baseline + 2 - radius * Math.sin(angle), palette[index], 3.2);
    });
  });
  ctx.restore();
}

export function figureText(ctx, value, x, y, size, weight = 400, colour = COLOURS.text, align = 'left', maxWidth) {
  setFont(ctx, size, weight);
  ctx.textAlign = align;
  ctx.fillStyle = colour;
  if (maxWidth) ctx.fillText(value, x, y, maxWidth);
  else ctx.fillText(value, x, y);
  ctx.textAlign = 'left';
}

export function rule(ctx, x, y, width) {
  ctx.fillStyle = COLOURS.line;
  ctx.fillRect(x, y, width, 1.5);
}
