
interface NodeCardProps {
    title: string;
    description: string;
    icon: string;
}

export default function NodeCard({
    title,
    description,
    icon
}: NodeCardProps) {

    return (
        <article className="node-card">

            <div className="node-icon">
                {icon}
            </div>

            <h3>{title}</h3>

            <p>{description}</p>

        </article>
    );
}
