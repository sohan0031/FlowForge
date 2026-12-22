import { memo } from "react";
import { BaseEdge, getBezierPath, type EdgeProps } from "@xyflow/react";

export default memo(function FlowEdge(props: EdgeProps) {
    const [path,x,y] = getBezierPath(props);
    const branch = props.sourceHandleId;
    const tone = branch === "true" ? "var(--success)" : branch === "false" ? "var(--danger)" : "#88baff";
    return <g className="ff-wire" style={{color:tone}}>
        <BaseEdge id={props.id} path={path} interactionWidth={26}
            style={{stroke:props.selected ? "white" : tone, strokeWidth:props.selected ? 5 : 2.6}} />
        <path d={path} className="ff-trail" pathLength={100} pointerEvents="none" fill="none" />
        {typeof props.label === "string" && <g transform={`translate(${x},${y-20})`} pointerEvents="none">
            <rect x="-44" y="-13" width="88" height="26" rx="8" fill="#091124" stroke="currentColor" />
            <text y="4" textAnchor="middle" fill="currentColor" fontSize="12" fontWeight="700">{props.label.toUpperCase()}</text>
        </g>}
    </g>;
});
