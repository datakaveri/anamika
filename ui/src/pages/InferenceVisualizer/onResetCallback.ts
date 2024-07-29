/* eslint-disable react-hooks/rules-of-hooks */

import { Dispatch, MutableRefObject, SetStateAction, useCallback } from "react";
import { MapRef } from "react-map-gl";

export const onResetCallback = (
	mapRef: MutableRefObject<MapRef | undefined>,
	setHoverInfo: Dispatch<SetStateAction<null>>
) => {
	const onReset = useCallback(() => {
		mapRef.current?.flyTo({
			zoom: 11,
			center: [72.83096827770231, 21.174908190298602],
			duration: 2000,
		});
		setHoverInfo(null);
	}, [mapRef, setHoverInfo]);

	return onReset;
};
