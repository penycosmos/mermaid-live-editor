// 只处理单独声明、带双引号的普通矩形。Markdown、图标、HTML、连线等仍由 Mermaid 排版。
const declaration = /^\s*([\w-]{1,256})\["([^"]+)"\](?::{3}[\w-]+)?;?\s*$/;
const breaks = /<br\s*\/?>/gi;
const plain = /^[\p{L}\p{N} .·，。、（）()-]+$/u;

export function changedLabel(before: string, after: string) {
  if (before === after || after.length > 50_000) return;
  const lines = before.split('\n');
  const next = after.split('\n');
  if (lines.length !== next.length) return;
  const row = lines.findIndex((text, index) => text !== next[index]);
  if (row < 0 || lines.some((text, index) => index !== row && text !== next[index])) return;

  const old = declaration.exec(lines[row]);
  const edit = declaration.exec(next[row]);
  // 只有引号内的纯文字能改变，连换行标记也要逐字一致。
  if (!old || !edit || lines[row].replace(/"[^"]+"/, () => `"${edit[2]}"`) !== next[row]) return;
  if (old[2].match(breaks)?.join() !== edit[2].match(breaks)?.join()) return;
  // 同名节点可能被其他声明覆盖，不能凭旧画面判断哪一处生效。
  const definition = new RegExp(`(?:^|[^\\w-])${old[1]}\\s*[[({>@]`);
  if (lines.some((text, index) => index !== row && definition.test(text))) return;

  const previous = old[2].split(breaks);
  const replacement = edit[2].split(breaks);
  if ([...previous, ...replacement].some((part) => !plain.test(part) || part !== part.trim()))
    return;
  return { id: old[1], previous, replacement, statement: next[row] };
}

function collectLabels(svg: SVGSVGElement) {
  const labels = new Map<string, HTMLParagraphElement>();
  for (const node of svg.querySelectorAll('foreignObject[data-editor-node]')) {
    const id = node.getAttribute('data-editor-node');
    node.removeAttribute('data-editor-node');
    const paragraph = node.querySelector<HTMLParagraphElement>(
      ':scope > div > span.nodeLabel > p:only-child'
    );
    if (id && paragraph) labels.set(id, paragraph);
  }
  return labels;
}

function setLines(paragraph: HTMLParagraphElement, lines: string[]) {
  lines.forEach((text, index) => {
    paragraph.childNodes[index * 2].textContent = text;
  });
}

function fits(paragraph: HTMLParagraphElement, lines: string[]) {
  // 使用同一 SVG 中的实际字体和样式。读取 CSS 尺寸，避开画布的缩放矩阵。
  const source = paragraph.closest('foreignObject');
  if (!source || document.fonts?.status !== 'loaded') return false;
  const probes = [0, 1].map(() => {
    const clone = source.cloneNode(true) as SVGForeignObjectElement;
    clone.style.visibility = 'hidden';
    clone.setAttribute('width', '16384');
    return clone;
  });
  const original = probes[0].querySelector('div');
  const edited = probes[1].querySelector('div');
  const copy = edited?.querySelector<HTMLParagraphElement>(
    ':scope > span.nodeLabel > p:only-child'
  );
  if (!original || !edited || !copy) return false;
  original.style.setProperty('width', 'max-content', 'important');
  edited.style.setProperty('width', 'max-content', 'important');
  setLines(copy, lines);
  source.after(...probes);
  try {
    const [before, after] = [original, edited].map((div) => {
      const css = getComputedStyle(div);
      return { width: parseFloat(css.width), height: parseFloat(css.height) };
    });
    const width = Number(source.getAttribute('width'));
    const height = Number(source.getAttribute('height'));
    // CSSOM 返回的像素值会舍入，复测必须能还原原始排版，且前后尺寸完全一致。
    return (
      Math.abs(before.width - width) < 0.01 &&
      before.width === after.width &&
      Math.abs(before.height - height) < 0.01 &&
      before.height === after.height
    );
  } finally {
    for (const clone of probes) clone.remove();
  }
}

export function flowchartLabels(svg: SVGSVGElement) {
  // 节点标记仅用于把手绘转换前后的标签对应起来。上屏和导出前都移除。
  const labels = collectLabels(svg);
  const changes = new Map<string, string[]>();
  return {
    prepare(before: string, after: string) {
      const edit = changedLabel(before, after);
      if (!edit) return;
      const { id, previous, replacement } = edit;
      const paragraph = labels.get(id);
      if (
        !paragraph ||
        paragraph.childNodes.length !== previous.length * 2 - 1 ||
        Array.from(paragraph.childNodes).some((node, index) =>
          index % 2
            ? node.nodeName !== 'BR'
            : node.nodeType !== Node.TEXT_NODE || node.textContent !== previous[index / 2]
        ) ||
        !fits(paragraph, replacement)
      )
        return;
      return {
        statement: edit.statement,
        apply() {
          setLines(paragraph, replacement);
          changes.set(id, replacement);
        }
      };
    },
    copy(target: SVGSVGElement) {
      const copies = collectLabels(target);
      for (const [id, lines] of changes) {
        const paragraph = copies.get(id);
        if (paragraph) setLines(paragraph, lines);
      }
      return target;
    }
  };
}
