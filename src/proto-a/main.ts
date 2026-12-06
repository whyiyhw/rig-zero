function bootstrapProtoA(): void {
  const hudRoot = document.getElementById('hud-root');
  if (!hudRoot) return;
  hudRoot.innerHTML = `
    <div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:16px;pointer-events:auto;">
      <div style="background:#ededeb;border:2.5px solid #141416;border-radius:10px;padding:18px 22px;box-shadow:4px 4px 0 #141416;display:flex;align-items:center;gap:14px;font-weight:800;">
        <span style="background:#1e1f22;color:#22e568;padding:4px 8px;border-radius:4px;">RIG-0 // PROTO-A READY FOR BUILD</span>
        <a href="/" style="color:#141416;text-decoration:none;border:2px solid #141416;padding:4px 10px;border-radius:4px;background:#ffd000;">← HUB</a>
      </div>
    </div>
  `;
}

bootstrapProtoA();
