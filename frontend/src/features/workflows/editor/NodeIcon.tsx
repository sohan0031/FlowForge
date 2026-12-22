import { ArrowRight, Braces, Globe, GitBranch, Zap } from "lucide-react";
import type { WorkflowNodeType } from "./editor.model";
const icons = {trigger:Zap, http:Globe, transform:Braces, condition:GitBranch, output:ArrowRight};
export default function NodeIcon({type}: {type:WorkflowNodeType}) {
    const Icon = icons[type];
    return <span className={"ff-node-icon ff-node--"+type}><Icon size={28} aria-hidden="true" /></span>;
}
