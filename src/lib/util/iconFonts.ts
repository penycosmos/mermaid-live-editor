const loaded = new Map<string, Promise<FontFace[]>>();

export async function loadIconFonts(code: string) {
  const fonts = new Set<string>();
  const addFont = (style: string) => {
    if (/\b(?:fab|fa-brands)\b/.test(style)) fonts.add('400 1em "Font Awesome 7 Brands"');
    else if (/\b(?:far|fa-regular)\b/.test(style)) fonts.add('400 1em "Font Awesome 7 Free"');
    else fonts.add('900 1em "Font Awesome 7 Free"');
  };
  for (const match of code.matchAll(/\b(fa[blrs]?):fa-[\w-]+/g)) addFont(match[1]);
  for (const match of code.matchAll(/\bclass\s*=\s*(["'])([^"'<>]*\bfa-[\w-]+[^"'<>]*)\1/gi)) {
    addFont(match[2]);
  }
  if (!fonts.size) return;
  await import('@fortawesome/fontawesome-free/css/all.css');
  await Promise.allSettled(
    Array.from(fonts, (font) => {
      let loading = loaded.get(font);
      if (!loading) {
        loading = document.fonts.load(font).catch((error) => {
          loaded.delete(font);
          throw error;
        });
        loaded.set(font, loading);
      }
      return loading;
    })
  );
}
