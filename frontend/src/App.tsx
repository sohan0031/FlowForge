
import NodeCard from "./components/NodeCard";
import "./App.css";

const nodeTypes = [
    {
        id: "trigger",
        title: "Manual Trigger",
        description: "Start a workflow manually.",
        icon: "▶"
    },
    {
        id: "http",
        title: "HTTP Request",
        description: "Connect to external APIs.",
        icon: "🌐"
    },
    {
        id: "transform",
        title: "Data Transformation",
        description: "Extract and transform workflow data.",
        icon: "⇄"
    },
    {
        id: "condition",
        title: "Condition",
        description: "Choose an execution path based on a condition.",
        icon: "◇"
    },
    {
        id: "output",
        title: "Output",
        description: "Display the final workflow result.",
        icon: "▤"
    }
];

function App() {

    return (
        <div className="app">

            <header className="header">

                <div className="brand">
                    <span className="brand-logo">F</span>
                    <h2>FlowForge</h2>
                </div>

                <span className="header-label">
                    Workspace
                </span>

            </header>

            <main className="main-content">

                <section className="hero">

                    <span className="eyebrow">
                        WORKFLOW AUTOMATION PLATFORM
                    </span>

                    <h1>Welcome to FlowForge</h1>

                    <p>
                        Build, execute and monitor automated
                        workflows through a visual interface.
                    </p>

                </section>

                <section className="status-card">

                    <div className="status-heading">
                        <span className="status-dot"></span>
                        <strong>Frontend initialized</strong>
                    </div>

                    <p>
                        Backend integration is our next milestone.
                    </p>

                </section>

                <section className="nodes-section">

                    <h2>Workflow building blocks</h2>

                    <p className="section-description">
                        Planned reusable operations for
                        creating automated workflows.
                    </p>

                    <div className="node-grid">

                        {nodeTypes.map((node) => (

                            <NodeCard
                                key={node.id}
                                title={node.title}
                                description={node.description}
                                icon={node.icon}
                            />

                        ))}

                    </div>

                </section>

                <footer className="footer">
                    FlowForge · Development Foundation
                </footer>

            </main>

        </div>
    );
}

export default App;
