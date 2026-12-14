import type { Locator } from '@playwright/test'

/** Leaves the athlete with exactly these sports, on the list of Añadir and Editar atleta (#346). */
export async function setSports(dialog: Locator, ...names: string[]) {
  const button = dialog.getByRole('button', { name: /^Deporte / })
  await button.click()
  const options = dialog.getByRole('checkbox')
  for (const option of await options.all()) await option.setChecked(false)
  // On the name, not the box: that is where people click.
  for (const name of names) await dialog.locator('.sports-picker__option').getByText(name, { exact: true }).click()
  await button.click()
}
