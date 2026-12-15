import { createFileRoute } from "@tanstack/react-router";
import { KaleidApp } from "@/components/kaleid-app";

export const Route = createFileRoute("/")({ component: KaleidApp });
