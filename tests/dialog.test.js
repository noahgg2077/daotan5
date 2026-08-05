// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { uiConfirm, uiPrompt, uiChoice } from '../src/core/dialog.js';

afterEach(() => { document.body.innerHTML = ''; });

const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

describe('app 內對話框（取代 Electron 不支援的 window.prompt）', () => {
  it('uiConfirm：按確定回 true、取消回 false', async () => {
    const pOk = uiConfirm('刪除嗎？');
    const [ok, cancel] = document.querySelectorAll('.modal button');
    expect(ok.textContent).toBe('確定');
    click(ok);
    expect(await pOk).toBe(true);

    const pCancel = uiConfirm('刪除嗎？');
    click(document.querySelectorAll('.modal button')[1]);
    expect(await pCancel).toBe(false);
  });

  it('uiPrompt：輸入後確定回字串、取消回 null', async () => {
    const p = uiPrompt('模板名稱', '太歲疏文');
    const input = document.querySelector('.modal input');
    expect(input.value).toBe('太歲疏文');           // 預設值帶入
    input.value = '消災疏文';
    click([...document.querySelectorAll('.modal button')].find((b) => b.textContent === '確定'));
    expect(await p).toBe('消災疏文');

    const p2 = uiPrompt('名稱');
    click([...document.querySelectorAll('.modal button')].find((b) => b.textContent === '取消'));
    expect(await p2).toBeNull();
  });

  it('uiChoice：選項回對應 value、取消回 null', async () => {
    const p = uiChoice('選紙張', [{ label: 'A3 直式', value: 'a3p' }, { label: 'A4 直式', value: 'a4p' }]);
    click([...document.querySelectorAll('.modal button')].find((b) => b.textContent === 'A4 直式'));
    expect(await p).toBe('a4p');
  });

  it('關閉後移除 DOM，不殘留遮罩', async () => {
    const p = uiConfirm('x');
    expect(document.querySelector('.modal-mask')).not.toBeNull();
    click(document.querySelector('.modal button'));
    await p;
    expect(document.querySelector('.modal-mask')).toBeNull();
  });
});
