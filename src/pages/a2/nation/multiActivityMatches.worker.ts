import { buildRelationships } from "./multiRelationships";
import type { MultiOverview, OverviewIndex } from "./multiPatternsModel";
self.onmessage=(event:MessageEvent<{data:MultiOverview;index:OverviewIndex;focus?:number}>)=>{
    const {data,index,focus}=event.data;
    self.postMessage(buildRelationships(data,index,focus));
};
