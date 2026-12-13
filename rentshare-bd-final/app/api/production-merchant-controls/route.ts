import { authenticate, check, result, failure } from "../../lib/financeAccess";
import { merchantControl } from "../../lib/merchantControl";
import { readSecureJson } from "../../lib/secureRequest";

export async function POST(request:Request) {
  try {
    check(!new URL(request.url).search,400);
    const session=await authenticate(request);
    return result(await merchantControl(session.db,session,await readSecureJson(request,1200)));
  } catch(e){return failure(e);}
}
