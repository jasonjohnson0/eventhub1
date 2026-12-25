import { Link, useRouterState } from "@tanstack/react-router";
import {
  Calendar as CalendarIcon,
  Home,
  LayoutDashboard,
  Megaphone,
  Shield,
  Users,
  ScrollText,
  Settings,
  Inbox,
  Search,
  Map as MapIcon,
  MapPin,
  UserSquare2,
  ListPlus,
  Palette,
  Paintbrush,
  Code2,
  FileUp,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Input } from "@/components/ui/input";
import { getCategoryCounts } from "@/lib/search.functions";
import { CATEGORIES, categoryLabel, categoryClasses } from "@/lib/categories";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

const main = [
  { title: "Home", url: "/dashboard", icon: Home },
  { title: "Calendar", url: "/calendar", icon: CalendarIcon },
  { title: "Search", url: "/search", icon: Search },
  { title: "Map", url: "/map", icon: MapIcon },
  { title: "My sponsorships", url: "/sponsorships", icon: Megaphone },
  { title: "Settings", url: "/settings", icon: Settings },
];

// Everything here is coordinator tooling. "Submissions" used to live in `main`
// and rendered unconditionally, so an attendee who only ever wanted to RSVP saw
// a "review community event submissions" queue in their nav alongside Venues,
// Organizers and Custom fields -- none of it meant for them, all of it
// implying capability they do not have.
const coordinator = [
  { title: "Submissions", url: "/submissions", icon: Inbox },
  { title: "Import events", url: "/coordinator/import", icon: FileUp },
  { title: "Venues", url: "/coordinator/settings/venues", icon: MapPin },
  { title: "Organizers", url: "/coordinator/settings/organizers", icon: UserSquare2 },
  { title: "Custom fields", url: "/coordinator/settings/custom-fields", icon: ListPlus },
  { title: "Branding", url: "/coordinator/settings/branding", icon: Paintbrush },
  { title: "Styling", url: "/coordinator/settings/styling", icon: Palette },
  { title: "Embed", url: "/coordinator/settings/embed", icon: Code2 },
];

const admin = [
  { title: "Overview", url: "/admin", icon: LayoutDashboard, exact: true },
  { title: "Moderation", url: "/admin/moderation", icon: Shield },
  { title: "Sponsorship", url: "/admin/sponsorship", icon: Megaphone },
  { title: "Users", url: "/admin/users", icon: Users },
  { title: "Audit Log", url: "/admin/audit", icon: ScrollText },
];

export function AppSidebar({
  isAdmin,
  coordinatorState,
}: {
  isAdmin: boolean;
  coordinatorState: "none" | "pending" | "complete";
}) {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const currentPath = useRouterState({ select: (r) => r.location.pathname });
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    getCategoryCounts().then(setCounts).catch(() => undefined);
  }, []);
  const isActive = (url: string, exact?: boolean) =>
    exact ? currentPath === url : currentPath === url || currentPath.startsWith(url + "/");

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="px-3 pt-4">
        <Link to="/" className="flex items-center gap-2 text-lg font-bold">
          <span className="inline-block h-6 w-6 rounded-md bg-gradient-to-br from-fuchsia-500 to-violet-500" />
          {!collapsed && <span>EventHawk</span>}
        </Link>
      </SidebarHeader>
      <SidebarContent>
        {!collapsed && (
          <div className="space-y-3 px-3 pb-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                navigate({ to: "/search", search: { q, category: "", startDate: "", endDate: "", near: "", radius: 0 } });
              }}
            >
              <Input
                placeholder="Search events…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="h-8 text-xs"
              />
            </form>
            <div>
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Upcoming community events
              </div>
              <div className="flex flex-wrap gap-1">
                {CATEGORIES.map((c) => (
                  <button
                    key={c}
                    onClick={() =>
                      navigate({
                        to: "/search",
                        search: { q: "", category: c, startDate: "", endDate: "", near: "", radius: 0 },
                      })
                    }
                    className={`rounded-full px-2 py-0.5 text-[10px] capitalize ${categoryClasses(c)}`}
                  >
                    {categoryLabel(c)} {counts[c] ? `· ${counts[c]}` : ""}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
        <SidebarGroup>
          <SidebarGroupLabel>Main</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {main.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton asChild isActive={isActive(item.url)}>
                    <Link to={item.url} className="flex items-center gap-2">
                      <item.icon className="h-4 w-4" />
                      {!collapsed && <span>{item.title}</span>}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {coordinatorState !== "none" && (
          <SidebarGroup>
            <SidebarGroupLabel>Coordinator</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {coordinator.map((item) => (
                  <SidebarMenuItem key={item.url}>
                    <SidebarMenuButton asChild isActive={isActive(item.url)}>
                      <Link to={item.url} className="flex items-center gap-2">
                        <item.icon className="h-4 w-4" />
                        {!collapsed && <span>{item.title}</span>}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {isAdmin && (
          <SidebarGroup>
            <SidebarGroupLabel>Admin</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {admin.map((item) => (
                  <SidebarMenuItem key={item.url}>
                    <SidebarMenuButton asChild isActive={isActive(item.url, item.exact)}>
                      <Link to={item.url} className="flex items-center gap-2">
                        <item.icon className="h-4 w-4" />
                        {!collapsed && <span>{item.title}</span>}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>
      <SidebarFooter className="p-3">
        {!collapsed && (
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await supabase.auth.signOut();
              window.location.href = "/";
            }}
          >
            Sign out
          </Button>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}