export class HostBridge {
  constructor() {
    this.onHostCommand = null;
    this.onHostAck = null;
    window.addEventListener("message", (event) => {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === "ACCUPOWER_CONFIGURE" && typeof this.onHostCommand === "function") {
        this.onHostCommand(data.payload || {});
      } else if (data.type === "ACCUPOWER_TRIAL_ACK" && typeof this.onHostAck === "function") {
        this.onHostAck(data.payload || {});
      }
    });
  }

  sendTrialResult(trial) {
    const payload = {
      type: "ACCUPOWER_TRIAL_COMPLETED",
      source: "accupower-lab",
      trial
    };
    const targets = [];

    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(payload, "*");
      targets.push("opener");
    }
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(payload, "*");
      targets.push("parent");
    }
    window.dispatchEvent(new CustomEvent("accupower:trial-completed", { detail: trial }));

    return {
      delivered: targets.length > 0,
      targets,
      payload
    };
  }
}
