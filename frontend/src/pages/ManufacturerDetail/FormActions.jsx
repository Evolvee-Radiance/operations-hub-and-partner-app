export default function FormActions({ onSave, onDiscard, saveLabel, saving, disabled, saveDisabled }) {
    const buttonsDisabled = saving || disabled;

    return (
        <>
            <button
                className="primary"
                onClick={onSave}
                disabled={buttonsDisabled || saveDisabled}
            >
                {saving ? 'Saving…' : saveLabel}
            </button>

            <button
                onClick={onDiscard}
                disabled={buttonsDisabled}
            >
                Discard draft
            </button>
        </>
    )
}