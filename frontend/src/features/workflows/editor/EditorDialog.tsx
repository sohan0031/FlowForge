import { useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";

export default function EditorDialog({ title, cancel, children }: {
    title: string;
    cancel: () => void;
    children: ReactNode;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    useLayoutEffect(() => {
        const dialog = ref.current!;
        dialog.showModal();
        return () => dialog.close();
    }, []);
    return (
        <dialog ref={ref} className="ff-dialog" aria-labelledby="ff-confirm-title"
            onCancel={event => { event.preventDefault(); cancel(); }}>
            <h2 id="ff-confirm-title">{title}</h2>
            <div className="ff-actions">
                <button type="button" onClick={cancel}>Cancel</button>
                {children}
            </div>
        </dialog>
    );
}
