<script lang="ts">
  import { Button, buttonVariants } from '$/components/ui/button';
  import * as Dialog from '$/components/ui/dialog';
  import * as Tooltip from '$/components/ui/tooltip';
  import { Input } from '$/components/ui/input';
  import { ToggleGroup } from '$/components/ui/toggle-group';
  import { TID } from '$/constants';
  import type View from './View.svelte';
  import { prepareExportSvg } from '$/util/exportSvg';
  import { validatedState } from '$/util/state.svelte';
  import { downloadFile } from '$/util/util';
  import { notify } from '$/util/notify';
  import { toBase64 } from 'js-base64';
  import dayjs from 'dayjs';
  import Download from 'lucide-svelte/icons/download';
  import Copy from 'lucide-svelte/icons/copy';
  import ImageIcon from 'lucide-svelte/icons/image';
  import FileImage from 'lucide-svelte/icons/file-image';
  import Minus from 'lucide-svelte/icons/minus';
  import Plus from 'lucide-svelte/icons/plus';

  let { getDiagram, tipOffset }: { getDiagram: View['getExportDiagram']; tipOffset: number } =
    $props();

  let imageSizeMode = $state<'auto' | 'width' | 'height'>('auto');
  let imageSize = $state(1080);
  let sizeInput = $state<HTMLInputElement | null>(null);
  const stepSize = (step: number) => {
    if (!sizeInput) return;
    sizeInput.stepUp(step);
    imageSize = sizeInput.valueAsNumber;
  };
  let exporting = $state(false);
  const disabled = $derived(exporting || !!validatedState.current.error);

  const download = (extension: string, blob: Blob) =>
    downloadFile(`mermaid-${dayjs().format('YYYY-MM-DD-HHmmss')}.${extension}`, blob);

  export async function exportDiagram(format: 'png' | 'svg' | 'clipboard') {
    if (exporting) return;
    if (
      imageSizeMode !== 'auto' &&
      (!Number.isFinite(imageSize) || imageSize < 3 || imageSize > 10000)
    ) {
      notify('图片尺寸须为 3 至 10000 像素');
      return;
    }
    exporting = true;
    try {
      const { graphDiv, copy, rough, background } = await getDiagram();
      const svg = await prepareExportSvg(graphDiv, rough, copy(), background);
      const box = graphDiv.getBoundingClientRect();
      const width = svg.viewBox.baseVal.width || box.width;
      const height = svg.viewBox.baseVal.height || box.height;
      let outputWidth = width * 2;
      let outputHeight = height * 2;
      if (imageSizeMode === 'width') {
        outputWidth = imageSize;
        outputHeight = (imageSize * height) / width;
      } else if (imageSizeMode === 'height') {
        outputHeight = imageSize;
        outputWidth = (imageSize * width) / height;
      }
      outputWidth = Math.trunc(outputWidth);
      outputHeight = Math.trunc(outputHeight);
      svg.setAttribute('width', String(outputWidth));
      svg.setAttribute('height', String(outputHeight));
      const markup = new XMLSerializer().serializeToString(svg);
      if (format === 'svg') {
        download('svg', new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }));
        return;
      }
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('图表转换失败，请检查图表中的本地资源'));
        // 含 HTML 标签的 SVG 通过数据地址解码，画布才能读取像素。
        image.src = `data:image/svg+xml;base64,${toBase64(markup)}`;
      });
      const canvas = document.createElement('canvas');
      canvas.width = outputWidth;
      canvas.height = outputHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('无法创建图片画布');
      context.fillStyle = svg.style.backgroundColor;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('无法生成图片'))))
      );
      if (format === 'png') download('png', blob);
      else {
        await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
        notify('图片已复制');
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : '导出失败');
    } finally {
      exporting = false;
    }
  }
</script>

<Dialog.Root>
  <Tooltip.Root>
    <Tooltip.Trigger>
      {#snippet child({ props })}
        <Dialog.Trigger
          {...props}
          aria-label="导出"
          class={buttonVariants({ variant: 'ghost', size: 'icon', class: 'export-trigger' })}
          ><Download /></Dialog.Trigger>
      {/snippet}
    </Tooltip.Trigger>
    <Tooltip.Content strategy="fixed" side="bottom" sideOffset={tipOffset}>导出</Tooltip.Content>
  </Tooltip.Root>
  <Dialog.Content
    workspace
    icon={Download}
    class="max-w-md"
    heading="导出图表"
    description="在本机生成图片，字体与图标随文件保存。">
    <div class="flex flex-col gap-4">
      <fieldset class="min-w-0">
        <legend class="mb-2 text-sm font-medium">图片尺寸</legend>
        <ToggleGroup
          bind:value={imageSizeMode}
          options={{ auto: '自动', width: '指定宽度', height: '指定高度' }} />
        {#if imageSizeMode !== 'auto'}
          <div class="mt-3 flex items-center gap-2">
            <label class="relative min-w-0 flex-1">
              <Input
                type="number"
                min="3"
                max="10000"
                class="pr-14"
                bind:ref={sizeInput}
                bind:value={imageSize}
                aria-label="导出尺寸" />
              <span class="pointer-events-none absolute inset-y-0 right-4 flex items-center text-xs"
                >像素</span>
            </label>
            <Button
              variant="outline"
              class="size-11 p-0"
              aria-label="减小尺寸"
              onclick={() => stepSize(-1)}><Minus class="size-4" /></Button>
            <Button
              variant="outline"
              class="size-11 p-0"
              aria-label="增大尺寸"
              onclick={() => stepSize(1)}><Plus class="size-4" /></Button>
          </div>
        {/if}
      </fieldset>
      <div class="export-actions grid auto-cols-fr grid-flow-col gap-2">
        <Button onclick={() => exportDiagram('png')} {disabled} data-testid={TID.downloadPNG}>
          <ImageIcon />保存 PNG
        </Button>
        <Button onclick={() => exportDiagram('svg')} {disabled} data-testid={TID.downloadSVG}>
          <FileImage />保存 SVG
        </Button>
        {#if typeof ClipboardItem !== 'undefined'}
          <Button onclick={() => exportDiagram('clipboard')} {disabled}><Copy />复制图片</Button>
        {/if}
      </div>
      {#if exporting}<p role="status" class="text-center text-xs text-muted-foreground">
          正在生成图片…
        </p>{/if}
    </div>
  </Dialog.Content>
</Dialog.Root>
