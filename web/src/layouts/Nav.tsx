import { useEffect, useMemo, useState } from "react";
import { Link, matchPath, useLocation, useNavigate } from "react-router-dom";
import { Avatar, Button, Drawer, Dropdown, Grid, Menu } from "antd";
import { MenuOutlined, TeamOutlined, UserOutlined } from "@ant-design/icons";

import { navRouter } from "@/router";
import ROUTER_PATH from "@/router/section/router-path";
import ThemeSwitch from "@/theme/theme-switch";
import { useAuthStore } from "@/stores/auth";
import { useGlobalStore } from "@/stores/global";
import { base64ToImg } from "@/utils/img";
import { clearAuthCookie } from "@/utils/cookie";
import { RoleKey } from "@/types/enum";
import styles from "./layout.module.css";

import type { MenuProps } from "antd";
import type { NavRouter } from "@/router";

type MenuItems = NonNullable<MenuProps["items"]>;

function menuFor(routes: NavRouter[], allowed: Set<string> | null): MenuItems {
  return routes.flatMap<MenuItems[number]>(node => {
    if (node.children) {
      const children = menuFor(node.children, allowed);
      return children.length ? [{ key: node.id, label: node.name, children }] : [];
    }
    if (allowed && !node.forAllUsers && !allowed.has(node.path)) return [];
    return [{ key: node.path, label: <Link to={node.path}>{node.name}</Link> }];
  });
}

export const Nav = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const desktop = Grid.useBreakpoint().lg;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const messageApi = useGlobalStore(s => s.messageApi);
  const { role, menuRoles, user, storeLogout } = useAuthStore();
  const items = useMemo(() => menuFor(navRouter, role?.role_key === RoleKey.SUPER_ADMIN
    ? null : new Set(menuRoles?.map(item => item.link_url))), [role?.role_key, menuRoles]);
  const menuPath = matchPath(ROUTER_PATH.hotspotStock, location.pathname) ? ROUTER_PATH.hotspots
    : matchPath(ROUTER_PATH.subscribe.detail, location.pathname) ? ROUTER_PATH.subscribe.home
    : location.pathname.startsWith("/reports/attachments") ? ROUTER_PATH.reports
    : location.pathname === "/research/skills" ? ROUTER_PATH.research : location.pathname;

  useEffect(() => { setDrawerOpen(false); }, [location.key, desktop]);

  const handleLogout = async () => {
    try {
      if (await storeLogout()) {
        clearAuthCookie();
        navigate(ROUTER_PATH.login);
      } else {
        messageApi?.error("退出登录失败");
      }
    } catch {
      messageApi?.error("退出登录失败");
    }
  };

  return (
    <header className={styles.header}>
      <div className={styles.bar}>
        <Button type="text" className={styles.menuButton} icon={<MenuOutlined />}
          aria-label="打开导航菜单" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)} />
        <nav className={styles.desktopNav} aria-label="主导航">
          <Menu mode="horizontal" selectedKeys={[menuPath]} items={items} />
        </nav>
        <div className={styles.account}>
          <ThemeSwitch />
          <Link className={styles.userLink} to={ROUTER_PATH.user.operation} aria-label="用户管理" title="用户管理">
            <TeamOutlined />
          </Link>
          <Dropdown trigger={desktop ? ["click", "hover"] : ["click"]} menu={{ items: [
            { key: "profile", label: <Link to={ROUTER_PATH.user.root}>个人信息</Link> },
            { key: "logout", label: "登出", onClick: handleLogout },
          ] }}>
            <button type="button" aria-label="账户菜单" className={styles.avatar}>
              <Avatar src={user?.avatar ? base64ToImg(user.avatar) : undefined} icon={<UserOutlined />} />
            </button>
          </Dropdown>
        </div>
      </div>
      <Drawer placement="left" width="min(320px, 88vw)" title="导航菜单"
        open={drawerOpen && !desktop} onClose={() => setDrawerOpen(false)}
        styles={{ body: { padding: "8px 0" } }}>
        <nav aria-label="移动端主导航">
          <Menu mode="inline" items={items} selectedKeys={[menuPath]} onClick={() => setDrawerOpen(false)} />
        </nav>
      </Drawer>
    </header>
  );
};

export default Nav;
