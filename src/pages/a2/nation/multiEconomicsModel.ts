/** Cached, scope-bounded economic records; an offer date is not an acceptance. */
export interface EconomicTrade {
    tradeId: number;
    sellerNationId: number;
    buyerNationId: number;
    offeredAtMs: number;
    acceptedAtMs?: number | null;
    resource: string;
    quantity: number;
    pricePerUnit: number;
    totalMoney: number;
    priceBand: "LOW" | "HIGH";
    referencePricePerUnit?: number | null;
    priceRatio?: number | null;
}
export interface EconomicTransfer {
    transactionId: number;
    senderNationId: number;
    receiverNationId: number;
    transferredAtMs: number;
    resources: Record<string, number>;
}
export interface MultiEconomics {
    generatedAtMs: number;
    windowStartMs: number;
    nationIds: number[];
    trades: EconomicTrade[];
    transfers: EconomicTransfer[];
    tradesOmitted: boolean;
    transfersOmitted: boolean;
}
export type EconomicEvent =
    | {kind:"trade"; time: number; trade: EconomicTrade}
    | {kind:"transfer"; time: number; transfer: EconomicTransfer};
export interface EconomicPair {
    key: string;
    first: number;
    second: number;
    events: EconomicEvent[];
    trades: number;
    transfers: number;
    newest: number;
    largestTradeGap: number | null;
    /** Positive means net cash to second nation, negative to first. */
    bankNetCash: number;
    /** Signed price difference from known references, oriented toward second nation. Null = no usable reference. */
    tradeNetGap: number | null;
    tradeReferencedCount: number;
    bankCash: number;
    tradeCash: number;
    tradeGoods: Record<string,number>;
    bankGoods: Record<string,number>;
}
/** Approximate difference from a persisted posted-week reference, not inferred money transferred. */
export function tradePriceGap(trade: EconomicTrade): number | null {
    const reference=trade.referencePricePerUnit;
    if(reference==null||!Number.isFinite(reference)||reference<=0)return null;
    const gap=(trade.pricePerUnit-reference)*trade.quantity;
    return Number.isFinite(gap)?gap:null;
}
export function economicScope(ids: readonly number[]) {
    return [...new Set(ids)].sort((a,b)=>a-b);
}
export function economicPairs(data: MultiEconomics, requested: readonly number[]): EconomicPair[] {
    const ids=economicScope(requested), actual=economicScope(data.nationIds);
    if (ids.length<2||ids.length>40||actual.join(",")!==ids.join(",")||
        !Number.isFinite(data.generatedAtMs)||!Number.isFinite(data.windowStartMs)||data.windowStartMs>data.generatedAtMs) {
        throw new Error("Transaction response does not match the requested selection.");
    }
    const scope=new Set(ids), pairs=new Map<string,EconomicPair>();
    const add=(a:number,b:number,event:EconomicEvent,windowTime:number)=>{
        if (a===b||!scope.has(a)||!scope.has(b)||!Number.isFinite(event.time)||!Number.isFinite(windowTime)||
            windowTime<data.windowStartMs||windowTime>data.generatedAtMs) {
            throw new Error("Transaction response contains a record outside the requested selection or period.");
        }
        const first=Math.min(a,b), second=Math.max(a,b), key=first+":"+second;
        let pair=pairs.get(key);
        if(!pair){pair={key,first,second,events:[],trades:0,transfers:0,newest:0,largestTradeGap:null,bankNetCash:0,tradeNetGap:null,tradeReferencedCount:0,bankCash:0,tradeCash:0,tradeGoods:{},bankGoods:{}};pairs.set(key,pair);}
        pair.events.push(event);
        if(event.kind==="trade"){
            pair.trades++;
            pair.tradeCash+=Math.abs(event.trade.totalMoney);
            const resource=event.trade.resource.toUpperCase();
            pair.tradeGoods[resource]=(pair.tradeGoods[resource]??0)+Math.abs(event.trade.quantity);
            const gap=tradePriceGap(event.trade);
            if(gap!==null){
                pair.largestTradeGap=Math.max(pair.largestTradeGap??0,Math.abs(gap));
                pair.tradeReferencedCount++;
                // Over-reference price benefits the seller relative to that reference;
                // under-reference price benefits the buyer. Positive is toward second.
                pair.tradeNetGap=(pair.tradeNetGap??0)+gap*(event.trade.sellerNationId===second?1:-1);
            }
        } else {
            pair.transfers++;
            for(const [resource,amount] of Object.entries(event.transfer.resources)){
                const key=resource.toUpperCase();
                if(key==="MONEY"){
                    pair.bankCash+=Math.abs(amount);
                    pair.bankNetCash+=amount*(event.transfer.receiverNationId===second?1:-1);
                }
                else pair.bankGoods[key]=(pair.bankGoods[key]??0)+Math.abs(amount);
            }
        }
        pair.newest=Math.max(pair.newest,event.time);
    };
    for(const trade of data.trades) {
        // The offer is the observable window key even when an acceptance is known.
        const time=trade.acceptedAtMs??trade.offeredAtMs;
        add(trade.sellerNationId,trade.buyerNationId,{kind:"trade",time,trade},trade.offeredAtMs);
    }
    for(const transfer of data.transfers)add(transfer.senderNationId,transfer.receiverNationId,{kind:"transfer",time:transfer.transferredAtMs,transfer},transfer.transferredAtMs);
    for(const pair of pairs.values())pair.events.sort((a,b)=>b.time-a.time);
    return [...pairs.values()].sort((a,b)=>b.events.length-a.events.length||b.newest-a.newest||a.first-b.first||a.second-b.second);
}
