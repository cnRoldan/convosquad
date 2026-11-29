export async function swipeTouch(page, { x = 120, y = 250, dx = 0, dy = 130 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', [{ x, y }]);
    for (let i = 1; i <= 6; i++) {
      await send('touchMove', [{ x: Math.round(x + dx * i / 6), y: Math.round(y + dy * i / 6) }]);
    }
    await send('touchEnd', []);
  } finally {
    await cdp.detach();
  }
}
