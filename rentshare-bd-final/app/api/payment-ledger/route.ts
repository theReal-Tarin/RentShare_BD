import {authenticate, authorize, check, failure, result, validId} from "../../lib/financeAccess";
import {ledger, verifiedReceipt} from "../../lib/financialRecords";

export async function GET(request:Request) {
  try{
    const s=await authenticate(request);
    const params=new URL(request.url).searchParams;
    const after=params.get("after");
    check(Array.from(params.keys()).length===(after===null?0:1) && (after===null||validId(after)),400,"Invalid page.");
    return result(await s.db.runTransaction(async tx=>{
      await authorize(tx,s.db,s);
      let query=ledger(s.db,s.uid).orderBy("__name__").limit(11);
      if(after)query=query.startAfter(after);
      const rows=await tx.get(query);
      const entries=await Promise.all(rows.docs.slice(0,10).map(async doc=>{
        const d=doc.data();
        check(validId(doc.id) && validId(d.invoiceId) && d.ownerUid===s.uid && d.mode==="live" &&
          ["payment","refund"].includes(d.kind));
        const refund=d.kind==="refund";
        const receipt=await verifiedReceipt(s.db,tx,d.invoiceId,refund);
        if(refund)await verifiedReceipt(s.db,tx,d.invoiceId);
        check(receipt.id===doc.id && [receipt.payerUid,receipt.recipientUid].includes(s.uid));
        const direction=(receipt.payerUid===s.uid)===refund?"incoming":"outgoing";
        return {id:doc.id,invoiceId:d.invoiceId,description:receipt.description,amountPaisa:receipt.amountPaisa,
          currency:"BDT",purpose:receipt.purpose,method:"bkash",mode:"live",status:refund?"refunded":"paid",direction,
          receipt:{reference:receipt.reference,paidAtMs:receipt.recordedAtMs}};
      }));
      return {entries,nextCursor:rows.size>10?entries[9].id:null,paymentsEnabled:false};
    },{readOnly:true}));
  }catch(e){return failure(e);}
}
