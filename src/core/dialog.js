// Electron renderer 不支援 window.prompt（會丟例外），window.confirm 雖可用但為
// 阻塞式原生對話框。這裡用 app 內 Promise 版對話框取代，沿用 index.css 的 .modal 樣式。

function mount(build) {
  return new Promise((resolve) => {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    const box = document.createElement('div');
    box.className = 'modal';
    mask.appendChild(box);
    document.body.appendChild(mask);

    const close = (value) => { document.body.removeChild(mask); resolve(value); };
    build(box, close);
  });
}

// 確認：回傳 true/false
export function uiConfirm(message, { okText = '確定', cancelText = '取消' } = {}) {
  return mount((box, close) => {
    const p = document.createElement('p');
    p.style.whiteSpace = 'pre-wrap';
    p.textContent = message;
    const bar = document.createElement('p');
    const ok = document.createElement('button');
    ok.className = 'primary'; ok.textContent = okText;
    ok.onclick = () => close(true);
    const cancel = document.createElement('button');
    cancel.textContent = cancelText;
    cancel.onclick = () => close(false);
    bar.append(ok, document.createTextNode(' '), cancel);
    box.append(p, bar);
    ok.focus();
  });
}

// 輸入：回傳字串，取消回傳 null
export function uiPrompt(message, defaultValue = '') {
  return mount((box, close) => {
    const p = document.createElement('p');
    p.style.whiteSpace = 'pre-wrap';
    p.textContent = message;
    const input = document.createElement('input');
    input.value = defaultValue;
    input.style.width = '100%';
    input.onkeydown = (e) => { if (e.key === 'Enter') close(input.value); if (e.key === 'Escape') close(null); };
    const bar = document.createElement('p');
    const ok = document.createElement('button');
    ok.className = 'primary'; ok.textContent = '確定';
    ok.onclick = () => close(input.value);
    const cancel = document.createElement('button');
    cancel.textContent = '取消';
    cancel.onclick = () => close(null);
    bar.append(ok, document.createTextNode(' '), cancel);
    box.append(p, input, bar);
    input.focus(); input.select();
  });
}

// 單選：choices = [{label, value}]；回傳 value，取消回傳 null
export function uiChoice(message, choices) {
  return mount((box, close) => {
    const p = document.createElement('p');
    p.textContent = message;
    box.appendChild(p);
    for (const c of choices) {
      const b = document.createElement('button');
      b.textContent = c.label;
      b.style.display = 'block';
      b.style.width = '100%';
      b.style.margin = '.25rem 0';
      b.style.textAlign = 'left';
      b.onclick = () => close(c.value);
      box.appendChild(b);
    }
    const cancel = document.createElement('button');
    cancel.textContent = '取消';
    cancel.style.marginTop = '.5rem';
    cancel.onclick = () => close(null);
    box.appendChild(cancel);
  });
}
