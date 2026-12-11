import { expect, test, type Page } from '@playwright/test';
import { utils, write } from 'xlsx';
import { readWorkspace } from './workspace';

type Row = [name: string, grades: string, max: number, target: number, description?: string];

function workbook(...sheets: Row[][]) {
  const book = utils.book_new();
  for (const rows of sheets) {
    const sheet = utils.aoa_to_sheet([
      ['Name', 'Jahrgänge', 'Max', 'Soll', 'Beschreibung'],
      ...rows,
    ]);
    utils.book_append_sheet(book, sheet);
  }
  return {
    name: 'Projekte.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: write(book, { type: 'buffer', bookType: 'xlsx' }),
  };
}

async function openImport(page: Page, file: ReturnType<typeof workbook>) {
  await page.getByRole('button', { name: /Excel importieren|Import Excel/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type=file]').setInputFiles(file);
  return dialog;
}

const original = workbook([
  ['Foto AG', '7', 10, 8, 'Kamera mitbringen'],
  ['Schach', '7', 16, 12],
]);
const correction: Row = ['Foto   AG', '7-8', 24, 20];
const mixed = workbook([correction, ['Theater', '7', 18, 14]]);

test('a corrected workbook with the same filename can be cancelled, then merged once', async ({
  page,
}) => {
  await page.goto('/projects');
  const dialog = await openImport(page, original);
  await dialog.getByRole('button', { name: '2 hinzufügen' }).click();
  const savedProjects = async () => (await readWorkspace(page)).rounds[0].data.projects;
  await expect.poll(savedProjects).toHaveLength(2);
  const before = await savedProjects();

  await openImport(page, mixed);
  await expect(dialog.getByRole('status')).toContainText('schon in dieser Runde');
  await expect(dialog.getByRole('status')).toContainText('Foto AG');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Importieren', exact: true })).toBeDisabled();
  await dialog.getByRole('radio', { name: /Gesamte Projektliste/ }).check();
  await expect(dialog.getByRole('alert')).toContainText('Schach');
  await expect(dialog.getByRole('alert')).toContainText('Alle Verteilungen werden gelöscht');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  expect(await savedProjects()).toEqual(before);

  await openImport(page, mixed);
  await expect(dialog.getByRole('radio', { name: /Gesamte Projektliste/ })).not.toBeChecked();
  await dialog.getByRole('radio', { name: /Zusammenführen/ }).check();
  await dialog.getByRole('button', { name: 'Zusammenführen' }).click();
  await expect
    .poll(savedProjects)
    .toEqual([
      { ...before[0], grades: [7, 8], maxCapacity: 24, targetCapacity: 20 },
      before[1],
      expect.objectContaining({ name: 'Theater' }),
    ]);
  await page.reload();
  await expect(page.getByRole('cell', { name: 'Foto AG', exact: true })).toHaveCount(1);
  await expect(page.getByRole('cell', { name: '24', exact: true })).toBeVisible();
});

test('skip existing names or explicitly replace the list on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.addInitScript(() => localStorage.setItem('wunschplatz-lang', 'en'));
  await page.goto('/projects');
  const dialog = await openImport(page, original);
  await dialog.getByRole('button', { name: 'Add 2' }).click();
  await openImport(page, mixed);
  await dialog.getByRole('radio', { name: /Add new projects only/ }).check();
  await dialog.getByRole('button', { name: 'Add 1' }).click();
  await expect(page.getByRole('cell', { name: '10', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Theater', exact: true })).toBeVisible();

  await openImport(page, mixed);
  await expect(dialog.getByRole('status')).toContainText('2 projects');
  await expect(dialog.getByRole('radio', { name: /Add new projects only/ })).toHaveCount(0);
  await dialog.getByRole('radio', { name: /Replace the entire/ }).check();
  await expect(dialog.getByRole('alert')).toContainText('Schach');
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole('button', { name: 'Replace list' }).click();
  await expect(page.getByRole('cell', { name: '24', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Schach', exact: true })).toHaveCount(0);
  await expect(page.getByRole('cell', { name: 'Kamera mitbringen', exact: true })).toHaveCount(0);
});

test('a new selection resets overwrite and duplicate rows in one sheet still block import', async ({
  page,
}) => {
  await page.goto('/projects');
  const dialog = await openImport(page, original);
  await dialog.getByRole('button', { name: '2 hinzufügen' }).click();
  await openImport(page, original);
  const replace = dialog.getByRole('radio', { name: /Gesamte Projektliste/ });
  await replace.check();
  const input = dialog.locator('input[type=file]');
  await expect(input).toHaveValue('');
  await input.setInputFiles(workbook([correction], [['Schach', '7', 8, 7]]));
  await expect(dialog.getByRole('status')).toContainText('Foto AG');
  await expect(replace).not.toBeChecked();
  await replace.check();
  await dialog.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Sheet2' }).click();
  await expect(dialog.getByRole('status')).toContainText('Schach');
  await expect(replace).not.toBeChecked();
  await input.setInputFiles(workbook([correction, ['foto ag', '7', 11, 10]]));
  await expect(dialog).toContainText('Zeile 3');
  await expect(dialog).toContainText('in diesem Tabellenblatt mehrfach');
  await expect(dialog.getByRole('radio')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Importieren', exact: true })).toBeDisabled();
});
