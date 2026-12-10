"use client";
import type { ComponentProps } from "react";
import { LiveCommentList as List, LiveCommentInput as Input } from "@peebee/shared/creator-studio/LiveChat";
import { api } from "../../lib/api";
export function LiveCommentList(props: Omit<ComponentProps<typeof List>, "api">) {return <List {...props} api={api}/>;}
export function LiveCommentInput(props: Omit<ComponentProps<typeof Input>, "api">) {return <Input {...props} api={api}/>;}
