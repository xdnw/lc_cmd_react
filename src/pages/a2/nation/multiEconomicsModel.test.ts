import { describe, expect, it } from "vitest";
import { economicPairs, economicScope, tradePriceGap, type EconomicTrade, type MultiEconomics } from "./multiEconomicsModel";
const trade: EconomicTrade = {tradeId:1,sellerNationId:20,buyerNationId:10,offeredAtMs:120,acceptedAtMs:null,
    resource:"FOOD",quantity:400,pricePerUnit:1,totalMoney:400,priceBand:"LOW",referencePricePerUnit:null,priceRatio:null};
function sample(): MultiEconomics {
    return {generatedAtMs:300,windowStartMs:100,nationIds:[10,20,30],trades:[trade,{...trade,tradeId:2,sellerNationId:10,buyerNationId:20,offeredAtMs:125,acceptedAtMs:200}],
        transfers:[{transactionId:1,senderNationId:20,receiverNationId:10,transferredAtMs:170,resources:{MONEY:650_000,FOOD:75.25}}],tradesOmitted:false,transfersOmitted:false};
}
describe("selected group economics",()=>{
    it("uses distinct stable exact ids",()=>expect(economicScope([20,10,20,30])).toEqual([10,20,30]));
    it("groups both directions without changing actual seller, buyer or transfer amounts",()=>{
        const [pair]=economicPairs(sample(),[30,20,10]);
        expect([pair.first,pair.second,pair.trades,pair.transfers]).toEqual([10,20,2,1]);
        expect(pair.events.map(e=>e.time)).toEqual([200,170,120]);
        expect(pair.tradeCash).toBe(800);
        expect(pair.tradeGoods).toEqual({FOOD:800});
        expect(pair.bankCash).toBe(650_000);
        expect(pair.bankNetCash).toBe(-650_000);
        expect(pair.tradeNetGap).toBeNull();
        expect(pair.tradeReferencedCount).toBe(0);
        expect(pair.bankGoods).toEqual({FOOD:75.25});
        expect(pair.events[0]).toMatchObject({kind:"trade",trade:{sellerNationId:10,buyerNationId:20}});
        expect(pair.events[1]).toMatchObject({kind:"transfer",transfer:{senderNationId:20,receiverNationId:10,resources:{MONEY:650_000,FOOD:75.25}}});
        expect(pair.events[2]).toMatchObject({kind:"trade",trade:{acceptedAtMs:null,offeredAtMs:120}});
    });
    it("accepts absent nullable values without inventing an acceptance or reference",()=>{
        const d=sample();d.trades=[{...trade,acceptedAtMs:undefined,referencePricePerUnit:undefined,priceRatio:undefined}];
        expect(economicPairs(d,[10,20,30])[0].events.map(e=>e.time)).toEqual([170,120]);
    });
    it("keeps price-reference gaps and observed gross bank cash distinct",()=>{
        const d=sample();d.trades=[{...trade,referencePricePerUnit:100,priceRatio:0.01}];
        const [pair]=economicPairs(d,[10,20,30]);
        expect(tradePriceGap(trade)).toBeNull();
        expect(tradePriceGap(d.trades[0])).toBe(-39_600);
        expect(pair.largestTradeGap).toBe(39_600);expect(pair.bankCash).toBe(650_000);
        expect(pair.tradeNetGap).toBe(-39_600);expect(pair.tradeReferencedCount).toBe(1);
    });
    it("nets bank cash in opposite directions and signed known-reference deviation toward the beneficiary",()=>{
        const d=sample();
        d.transfers.push({transactionId:2,senderNationId:10,receiverNationId:20,transferredAtMs:180,resources:{MONEY:200_000}});
        // Both underpricing by first and overpricing by second favor second.
        d.trades=[
            {...trade,sellerNationId:10,buyerNationId:20,referencePricePerUnit:100},
            {...trade,tradeId:2,pricePerUnit:110,referencePricePerUnit:100,totalMoney:44_000,priceBand:"HIGH"},
            {...trade,tradeId:3,referencePricePerUnit:null}
        ];
        const [pair]=economicPairs(d,[10,20,30]);
        expect(pair.bankCash).toBe(850_000);expect(pair.bankNetCash).toBe(-450_000);
        expect(pair.tradeNetGap).toBe(43_600);expect(pair.tradeReferencedCount).toBe(2);
        expect(pair.trades).toBe(3);
        d.trades=[{...trade,referencePricePerUnit:100},{...trade,tradeId:2,sellerNationId:10,buyerNationId:20,referencePricePerUnit:100}];
        expect(economicPairs(d,[10,20,30])[0].tradeNetGap).toBe(0);
    });
    it("rejects mismatched selections and record parties instead of silently showing another group",()=>{
        expect(()=>economicPairs(sample(),[10,20])).toThrow("selection");
        const d=sample();d.trades=[{...trade,buyerNationId:99}];
        expect(()=>economicPairs(d,[10,20,30])).toThrow("outside");
    });
    it("uses posted window even if actual acceptance is known, rejects out-of-window records",()=>{
        const d=sample();d.trades=[{...trade,offeredAtMs:99,acceptedAtMs:130}];
        expect(()=>economicPairs(d,[10,20,30])).toThrow("period");
    });
    it("keeps empty and omitted event dimensions distinct in source result",()=>{
        const d=sample();d.trades=[];d.transfers=[];d.tradesOmitted=true;
        expect(economicPairs(d,[10,20,30])).toEqual([]);
        expect(d.tradesOmitted).toBe(true);expect(d.transfersOmitted).toBe(false);
    });
});
