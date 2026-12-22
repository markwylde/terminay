import type { Page } from '@playwright/test'

type DialogKind = 'alert' | 'confirm' | 'prompt'

export type DialogCall = {
  defaultValue?: string
  kind: DialogKind
  message: string
  response: boolean | string | null
}

type DialogState = {
  calls: DialogCall[]
  confirmDefault: boolean
  /** The design system's confirmations stay open for the test to answer. */
  confirmsLeftOpen: boolean
  confirmQueue: boolean[]
  promptDefault: string | null
  promptQueue: Array<string | null>
}

type DialogHostWindow = Window & {
  __terminayE2E?: {
    dialogs?: DialogState
  }
}

function installDialogStubsInPage(): void {
  const hostWindow = window as DialogHostWindow
  const existingState = hostWindow.__terminayE2E?.dialogs

  if (existingState) {
    return
  }

  const dialogState: DialogState = {
    calls: [],
    confirmDefault: true,
    confirmsLeftOpen: false,
    confirmQueue: [],
    promptDefault: null,
    promptQueue: [],
  }

  hostWindow.__terminayE2E = {
    ...hostWindow.__terminayE2E,
    dialogs: dialogState,
  }

  window.alert = (message?: string) => {
    dialogState.calls.push({
      kind: 'alert',
      message: String(message ?? ''),
      response: null,
    })
  }

  window.confirm = (message?: string) => {
    const response =
      dialogState.confirmQueue.length > 0 ? dialogState.confirmQueue.shift() ?? true : dialogState.confirmDefault

    dialogState.calls.push({
      kind: 'confirm',
      message: String(message ?? ''),
      response,
    })

    return response
  }

  // The design system's confirmation (`Confirm` in @terminay/design-system) is
  // real DOM: an alertdialog holding a title, a body, the verb button and
  // Cancel. It is answered here from the same queue as `window.confirm`, and
  // recorded the same way, with the title and body as the message.
  const answered = new WeakSet<Element>()
  const answerDesignSystemConfirms = () => {
    if (dialogState.confirmsLeftOpen) return
    for (const dialog of document.querySelectorAll('.tds-dialog[role="alertdialog"]')) {
      if (answered.has(dialog)) continue
      // Deleting a folder asks one question of its own, with a choice in it.
      // Tests answer it through `deleteDialog` in ./folders, and count it as
      // no extra prompt.
      if (dialog.hasAttribute('data-folder-delete-dialog')) continue
      const buttons = [...dialog.querySelectorAll<HTMLButtonElement>('.tds-dialog-actions button')]
      const cancelButton = buttons.find((button) => button.textContent?.trim() === 'Cancel')
      // The verb is last; a second answer such as Discard reads before Cancel.
      const verbButton = buttons.findLast((button) => button !== cancelButton)
      if (!cancelButton || !verbButton) continue
      answered.add(dialog)
      const response =
        dialogState.confirmQueue.length > 0 ? dialogState.confirmQueue.shift() ?? true : dialogState.confirmDefault
      const title = dialog.querySelector('h2')?.textContent ?? ''
      const body = dialog.querySelector('p')?.textContent ?? ''
      dialogState.calls.push({
        kind: 'confirm',
        message: body ? `${title}\n\n${body}` : title,
        response,
      })
      ;(response ? verbButton : cancelButton).click()
    }
  }
  new MutationObserver(answerDesignSystemConfirms).observe(document, { childList: true, subtree: true })
  answerDesignSystemConfirms()

  window.prompt = (message?: string, defaultValue?: string) => {
    const response =
      dialogState.promptQueue.length > 0 ? dialogState.promptQueue.shift() ?? null : dialogState.promptDefault

    dialogState.calls.push({
      defaultValue,
      kind: 'prompt',
      message: String(message ?? ''),
      response,
    })

    return response
  }
}

async function updateDialogState(
  page: Page,
  update:
    | { kind: 'clear-calls' }
    | { kind: 'leave-confirms-open' }
    | { kind: 'queue-confirm'; value: boolean }
    | { kind: 'queue-prompt'; value: string | null }
    | { kind: 'reset' }
    | { kind: 'set-confirm-default'; value: boolean }
    | { kind: 'set-prompt-default'; value: string | null },
): Promise<void> {
  await page.evaluate((nextUpdate) => {
    const state = (window as DialogHostWindow).__terminayE2E?.dialogs

    if (!state) {
      throw new Error('Dialog stubs are unavailable for this page')
    }

    switch (nextUpdate.kind) {
      case 'clear-calls':
        state.calls.length = 0
        break
      case 'leave-confirms-open':
        state.confirmsLeftOpen = true
        break
      case 'queue-confirm':
        state.confirmQueue.push(nextUpdate.value)
        break
      case 'queue-prompt':
        state.promptQueue.push(nextUpdate.value)
        break
      case 'reset':
        state.calls.length = 0
        state.confirmDefault = true
        state.confirmsLeftOpen = false
        state.confirmQueue.length = 0
        state.promptDefault = null
        state.promptQueue.length = 0
        break
      case 'set-confirm-default':
        state.confirmDefault = nextUpdate.value
        break
      case 'set-prompt-default':
        state.promptDefault = nextUpdate.value
        break
    }
  }, update)
}

export async function ensureDialogStubs(page: Page): Promise<void> {
  await page.addInitScript(installDialogStubsInPage)
  await page.evaluate(installDialogStubsInPage)
}

export function createDialogController(page: Page) {
  return {
    async clearCalls(): Promise<void> {
      await updateDialogState(page, { kind: 'clear-calls' })
    },

    async getCalls(): Promise<DialogCall[]> {
      return page.evaluate(() => {
        const state = (window as DialogHostWindow).__terminayE2E?.dialogs

        if (!state) {
          throw new Error('Dialog stubs are unavailable for this page')
        }

        return state.calls
      })
    },

    async reset(): Promise<void> {
      await updateDialogState(page, { kind: 'reset' })
    },

    /** Leave the design system's confirmations for the test to read and answer. */
    async leaveConfirmsOpen(): Promise<void> {
      await updateDialogState(page, { kind: 'leave-confirms-open' })
    },

    async setConfirmDefault(value: boolean): Promise<void> {
      await updateDialogState(page, { kind: 'set-confirm-default', value })
    },

    async queueConfirm(value: boolean): Promise<void> {
      await updateDialogState(page, { kind: 'queue-confirm', value })
    },

    async setPromptDefault(value: string | null): Promise<void> {
      await updateDialogState(page, { kind: 'set-prompt-default', value })
    },

    async queuePrompt(value: string | null): Promise<void> {
      await updateDialogState(page, { kind: 'queue-prompt', value })
    },
  }
}

export type DialogController = ReturnType<typeof createDialogController>
