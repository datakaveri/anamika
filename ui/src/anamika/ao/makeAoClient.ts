import { AoClient } from "./aoClient";
import { ANAMIKA_AO_URL } from "@/environments/environments";
import { getStoredToken } from "@/utils/authStorage";

/** Process-wide client; the token is read per request so a refreshed login is picked up. */
export const makeAoClient = () => new AoClient({ baseUrl: ANAMIKA_AO_URL, getToken: () => getStoredToken() });
