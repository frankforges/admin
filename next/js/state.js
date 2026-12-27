// Shared by every view. "private" is the panel of the private server: only its own sections. main.js fills it in at start.
export const app = { products: [], catalog: { mode: "demo" }, operator: null, operators: [], private: false, refresh() {}, async reload() {}, later() {}, setParams() {} };
