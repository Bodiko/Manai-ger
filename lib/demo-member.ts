import { currentUser, findMemberByUsername, type Member } from "@/lib/mock-data";
import { USE_MOCK } from "@/lib/auth-shared";

const key = "manai-ger.demo-member";

export function rememberDemoMember(member: Member) {
  sessionStorage.setItem(key, member.username);
}

export function readDemoMember() {
  return (USE_MOCK && findMemberByUsername(sessionStorage.getItem(key) ?? "")) || currentUser;
}

export function forgetDemoMember() {
  sessionStorage.removeItem(key);
}
