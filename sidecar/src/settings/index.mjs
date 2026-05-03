import { homedir } from 'node:os';
import { join } from 'node:path';

export function getDefaultSettings() {
  const home = homedir();
  return {
    model: {
      provider: process.env.LLM_PROVIDER ?? 'openai-compatible',
      base_url: process.env.LLM_BASE_URL ?? '',
      model: process.env.LLM_MODEL ?? '',
      api_key: '',
      api_key_configured: Boolean(process.env.LLM_API_KEY)
    },
    reminder: {
      enabled: true,
      paused: false,
      interval_minutes: 50,
      idle_reset_minutes: 5
    },
    privacy: {
      activity_recording: true,
      window_title_recording: true
    },
    file_search: {
      roots: [join(home, 'Desktop'), join(home, 'Documents')]
    },
    shortcuts: {
      command: 'Ctrl+Space',
      toggle_pet: 'Ctrl+Shift+P',
      toggle_reminder: 'Ctrl+Shift+R',
      today_summary: 'Ctrl+Alt+Y',
      enabled: true
    },
    pet: {
      always_on_top: true,
      keep_fully_on_screen: true
    }
  };
}

export function mergeSettings(saved = {}) {
  const defaults = getDefaultSettings();
  const savedShortcuts = { ...(saved.shortcuts ?? {}) };
  if (savedShortcuts.today_summary === 'Ctrl+Shift+S' || savedShortcuts.today_summary === 'Ctrl+Alt+S') {
    savedShortcuts.today_summary = defaults.shortcuts.today_summary;
  }
  return {
    ...defaults,
    ...saved,
    model: { ...defaults.model, ...(saved.model ?? {}) },
    reminder: { ...defaults.reminder, ...(saved.reminder ?? {}) },
    privacy: { ...defaults.privacy, ...(saved.privacy ?? {}) },
    file_search: { ...defaults.file_search, ...(saved.file_search ?? {}) },
    shortcuts: { ...defaults.shortcuts, ...savedShortcuts },
    pet: { ...defaults.pet, ...(saved.pet ?? {}) }
  };
}
