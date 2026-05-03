export function getDefaultSettings() {
  return {
    reminder: {
      enabled: true,
      interval_minutes: 50
    },
    privacy: {
      activity_recording: true,
      window_title_recording: true
    },
    pet: {
      always_on_top: true,
      keep_fully_on_screen: true
    }
  };
}

