<script lang="ts">
  // Half-size displacement textures, generated once. Flat centres stay neutral (128, 128).
  function lensMap(width: number, height: number, radius = 11) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return;
    const image = context.createImageData(width, height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        // The vector to the inner rectangle follows the curve around each corner.
        const dx = Math.max(radius, Math.min(width - radius, x + 0.5)) - (x + 0.5);
        const dy = Math.max(radius, Math.min(height - radius, y + 0.5)) - (y + 0.5);
        const strength = (127 * Math.hypot(dx, dy)) / (radius * radius);
        const offset = 4 * (y * width + x);
        image.data[offset] = 128 + dx * strength;
        image.data[offset + 1] = 128 + dy * strength;
        image.data[offset + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
    return canvas.toDataURL();
  }

  const maps = {
    bar: lensMap(158, 26),
    dock: lensMap(200, 22),
    menu: lensMap(80, 97),
    panel: lensMap(200, 360),
    rail: lensMap(34, 136)
  };
</script>

<svg aria-hidden="true" class="pointer-events-none absolute size-0">
  {#each Object.entries(maps) as [name, map] (name)}
    <filter
      id={`glass-${name}`}
      x="0"
      y="0"
      width="100%"
      height="100%"
      color-interpolation-filters="sRGB">
      {#if map}
        <feImage href={map} preserveAspectRatio="none" result="lens" />
        <feDisplacementMap
          in="SourceGraphic"
          in2="lens"
          scale="34"
          xChannelSelector="R"
          yChannelSelector="G" />
      {/if}
    </filter>
  {/each}
</svg>
