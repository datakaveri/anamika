import { MouseEvent, useState } from "react";
import {
	Box,
	Dialog,
	DialogContent,
	IconButton,
	Link,
	Typography,
	type SxProps,
	type Theme,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import GppGoodOutlinedIcon from "@mui/icons-material/GppGoodOutlined";
import SpiderFlow from "@/pages/SpiderFlow";

interface SecureDataLinkProps {
	/** Overrides the default link text. */
	label?: string;
	/** Overrides the default reassurance under the link. */
	note?: string;
	sx?: SxProps<Theme>;
}

/**
 * Link to the confidential-data-flow walkthrough, opened in a dialog over
 * whatever the user was doing.
 *
 * Both places this appears — the attestation gate and the output page while a
 * job runs — sit mid-wizard, where the step index and a good deal of
 * un-persisted state live in Redux and component state. A dialog leaves all of
 * that mounted: the job keeps polling behind it, and closing the dialog puts
 * the user back exactly where they were. (An earlier version opened `/overview`
 * in a new tab, which also protected the flow but cost a full SPA boot, and
 * left the reader to find their way back.)
 *
 * The trigger is still a real anchor to `/overview`, so ctrl/cmd/middle-click
 * gets a genuine new tab from the browser. Only a plain left click is
 * intercepted.
 */
export const SecureDataLink = ({
	label = "Know more about how your data is kept secure",
	note = "Opens here — your run keeps going behind it.",
	sx,
}: SecureDataLinkProps) => {
	const [open, setOpen] = useState(false);

	const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
		// Leave the browser's own "open elsewhere" gestures alone.
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		setOpen(true);
	};

	return (
		<>
			<Box
				sx={{
					display: "flex",
					flexDirection: "column",
					alignItems: "center",
					gap: 0.35,
					...sx,
				}}
			>
				<Link
					href="/overview"
					onClick={handleClick}
					underline="hover"
					sx={{
						display: "inline-flex",
						alignItems: "center",
						gap: 0.65,
						fontSize: "0.875rem",
						fontWeight: 500,
						color: "primary.main",
						textAlign: "center",
						cursor: "pointer",
					}}
				>
					<GppGoodOutlinedIcon sx={{ fontSize: 18 }} />
					{label}
				</Link>
				{note && (
					<Typography variant="caption" sx={{ color: "text.secondary" }}>
						{note}
					</Typography>
				)}
			</Box>

			<Dialog
				open={open}
				onClose={() => setOpen(false)}
				maxWidth="xl"
				fullWidth
				aria-label="How your data is kept secure"
				PaperProps={{
					sx: {
						height: "94vh",
						maxHeight: "94vh",
						// The walkthrough owns its own scrolling — see
						// .spider-flow--embedded. The paper must not add a second
						// scrollbar, or the pinned diagram sticks to the wrong box.
						overflow: "hidden",
						borderRadius: 2,
					},
				}}
			>
				<IconButton
					onClick={() => setOpen(false)}
					aria-label="Close"
					sx={{
						position: "absolute",
						top: 10,
						right: 12,
						zIndex: 2,
						bgcolor: "background.paper",
						border: 1,
						borderColor: "divider",
						"&:hover": { bgcolor: "action.hover" },
					}}
				>
					<CloseIcon fontSize="small" />
				</IconButton>

				<DialogContent sx={{ p: 0, overflow: "hidden", height: "100%" }}>
					{/* Mounted only while open, so the diagram's SMIL animations and
					    the IntersectionObserver do not run behind a closed dialog. */}
					{open && <SpiderFlow embedded />}
				</DialogContent>
			</Dialog>
		</>
	);
};

export default SecureDataLink;
