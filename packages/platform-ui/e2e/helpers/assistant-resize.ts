import type { Locator, Page } from '@playwright/test';

/** Drags an assistant side pane's resize handle `distance` px to the left — wider. */
export async function dragAssistantWider(page: Page, handle: Locator, distance: number): Promise<void> {
  const box = (await handle.boundingBox())!;
  const middleY = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, middleY);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - distance, middleY, { steps: 5 });
  await page.mouse.up();
}

export async function widthOf(locator: Locator): Promise<number> {
  return Math.round((await locator.boundingBox())!.width);
}
