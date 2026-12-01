import type { FeatureComponentIndex } from "@typings/feature";
import { tvButtonHandler, tvConfirmHandler, tvMenuHandler, tvModalHandler, tvPeopleHandler, tvPickHandler, tvSetHandler } from "./components/controls";

export default {
    feature: "tempvoice",
    handlers: [tvButtonHandler, tvMenuHandler, tvModalHandler, tvSetHandler, tvPickHandler, tvPeopleHandler, tvConfirmHandler],
} satisfies FeatureComponentIndex;
