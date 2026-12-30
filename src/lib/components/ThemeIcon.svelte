<script lang="ts">
  import Monitor from 'lucide-svelte/icons/monitor';
  import Moon from 'lucide-svelte/icons/moon';
  import Sun from 'lucide-svelte/icons/sun';
  import { mode, userPrefersMode } from 'mode-watcher';

  const icons = { system: Monitor, dark: Moon, light: Sun };
  const Icon = $derived(icons[userPrefersMode.current]);
</script>

{#key `${userPrefersMode.current}-${mode.current}`}
  <span class="theme-icon inline-flex" aria-hidden="true"><Icon /></span>
{/key}

<style>
  @media (prefers-reduced-motion: no-preference) {
    .theme-icon {
      animation: appear 240ms ease-out;
    }
    @keyframes appear {
      from {
        opacity: 0;
        transform: rotate(-40deg) scale(0.75);
      }
      to {
        opacity: 1;
        transform: rotate(0) scale(1);
      }
    }
  }
</style>
