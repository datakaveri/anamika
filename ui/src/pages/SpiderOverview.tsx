import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import SpiderFlow from "./SpiderFlow";

/**
 * `/overview` — the data-flow walkthrough as a full page.
 *
 * The walkthrough itself lives in SpiderFlow, which also runs inside the
 * dialog that SecureDataLink opens mid-wizard. This wrapper only adds the
 * page-level way out.
 */
const SpiderOverview = () => {
	const navigate = useNavigate();

	const handleBack = useCallback(() => {
		// Reached by a ctrl-click from the wizard, this page has no history of
		// its own — fall back to the app root rather than leaving the button dead.
		if (window.history.length > 1) {
			navigate(-1);
		} else {
			navigate("/");
		}
	}, [navigate]);

	return (
		<SpiderFlow>
			<button
				type="button"
				className="spider-flow__back"
				onClick={handleBack}
				aria-label="Go back"
			>
				<ArrowBackIcon sx={{ fontSize: 15 }} />
				Back
			</button>
		</SpiderFlow>
	);
};

export default SpiderOverview;
