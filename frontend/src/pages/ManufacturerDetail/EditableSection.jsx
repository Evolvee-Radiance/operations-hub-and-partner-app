export default function EditableSection({ classNameAs: ClassName = 'tile',
                                            headingAs: Heading = 'h2', title,
                                            canEdit, editing, onEdit, editActions,
                                            summary, optionalForm: form = summary, feedback }) {
    return (
        <section className={ClassName}>
            <header className="editable-section-heading">
                {title && <Heading>{title}</Heading>}
                {canEdit && editing ? form : summary}

                {feedback}
                {canEdit && (
                    <div className="editable-section-actions">
                        {editing
                            ? editActions
                            : <button type="button" onClick={onEdit}>Edit</button>
                        }
                    </div>
                )}
            </header>
        </section>
    );
}