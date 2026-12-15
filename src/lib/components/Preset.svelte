<script lang="ts">
  import { getSampleDiagrams, sampleLabels, type SampleExample } from '$/util/mermaid';
  import { replaceCode } from '$/util/state.svelte';
  import { ChevronRight } from 'lucide-svelte';

  const extras: Record<string, SampleExample[]> = {
    ZenUML: [
      {
        title: 'Order Service',
        isDefault: true,
        code: `zenuml
    title Order Service
    @Actor Client #FFEBE6
    @Boundary OrderController #0747A6
    @EC2 <<BFF>> OrderService #E3FCEF
    group BusinessService {
      @Lambda PurchaseService
      @AzureFunction InvoiceService
    }

    @Starter(Client)
    // \`POST /orders\`
    OrderController.post(payload) {
      OrderService.create(payload) {
        order = new Order(payload)
        if(order != null) {
          par {
            PurchaseService.createPO(order)
            InvoiceService.createInvoice(order)
          }
        }
      }
    }
    `
      }
    ]
  };

  const samples = { ...getSampleDiagrams(), ...extras };
  const mainDiagrams = [
    'Flowchart',
    'Class',
    'Sequence',
    'Entity Relationship',
    'State',
    'Mindmap'
  ];
  const order = [
    ...mainDiagrams,
    ...Object.keys(samples)
      .filter((name) => !mainDiagrams.includes(name))
      .sort()
  ];
</script>

<div class="h-full overflow-auto p-4">
  <p class="mb-4 text-xs leading-5 text-muted-foreground">
    选择一种图表开始。当前内容会先保存到本地历史。
  </p>
  <div class="flex flex-col gap-1">
    {#each order as name, index (name)}
      {#if index === 0 || index === mainDiagrams.length}<h3
          class="mb-1 px-2 pt-3 text-[10px] font-semibold tracking-wide text-muted-foreground">
          {index === 0 ? '常用图表' : '更多类型'}
        </h3>{/if}
      {@const label = sampleLabels[name] ?? name}
      <div class="group flex items-center rounded-lg hover:bg-muted">
        <button
          class="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2.5 text-left text-xs"
          onclick={() => replaceCode(samples[name][0].code)}
          title={name}>
          <span>{label}</span><ChevronRight size={14} class="text-muted-foreground opacity-40" />
        </button>
        {#if samples[name].length > 1}
          <select
            aria-label="{label}示例"
            class="mr-2 max-w-24 rounded border bg-card p-1 text-[10px] text-muted-foreground"
            value=""
            onchange={(event) => {
              replaceCode(samples[name][Number(event.currentTarget.value)].code);
              event.currentTarget.value = '';
            }}>
            <option value="" disabled>更多示例</option>
            {#each samples[name] as example, i (example.title)}<option value={i}
                >示例 {i + 1}</option
              >{/each}
          </select>
        {/if}
      </div>
    {/each}
  </div>
</div>
