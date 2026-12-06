import { expect, test } from "bun:test";
import { folderTableHeaders } from "./tableHeaders";
import { protectedColumns } from "../wizard/wizardJob";

test("a folder's tables get names and headers, so per-column keys carry <table>/<column>", async () => {
	const t = await folderTableHeaders([
		{ path: "w/north.csv", file: new File(["id,regno\n1,a\n"], "north.csv") },
		{ path: "w/south.csv", file: new File(["id,ward\n1,b\n"], "south.csv") },
	]);
	expect(t).toEqual([{ name: "w_north", header: ["id", "regno"] }, { name: "w_south", header: ["id", "ward"] }]);
	const cols = protectedColumns({ data_type: "d", d: { hashing_with_salt: ["regno", "ward"] } }, t);
	expect(cols.map((c) => `${c.table}/${c.column}`)).toEqual(["w_north/regno", "w_south/ward"]);
});
