export class HostBridge {
  constructor() {
    this.onHostCommand = null;
    window.addEventListener("message", (event) => {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === "ACCUPOWER_CONFIGURE" && typeof this.onHostCommand === "function") {
        this.onHostCommand(data.payload || {});
      }
    });
  }

  sendTrialResult(trial) {
    const payload = {
      type: "ACCUPOWER_TRIAL_COMPLETED",
      source: "accupower-lab",
      trial
    };
    if (window.opener && !window.opener.closed) window.opener.postMessage(payload, "*");
    if (window.parent && window.parent !== window) window.parent.postMessage(payload, "*");
    window.dispatchEvent(new CustomEvent("accupower:trial-completed", { detail: trial }));
    return payload;
  }
}
