package local.fukamin.firedesk;

import java.net.URI;

/** The installed app owns one fixed web origin; intents cannot replace it. */
public final class UrlPolicy {
    private final URI home;

    public UrlPolicy(String value) {
        home = parse(value);
        if (home == null || home.getFragment() != null || home.getQuery() != null) {
            throw new IllegalArgumentException("Invalid entry URL");
        }
    }

    private static URI parse(String value) {
        try {
            URI uri = new URI(value);
            if ((!"https".equals(uri.getScheme()) && !"http".equals(uri.getScheme()))
                    || uri.getHost() == null || uri.getRawUserInfo() != null) return null;
            return uri;
        } catch (Exception ignored) { return null; }
    }

    private static int port(URI uri) {
        return uri.getPort() == -1 ? ("https".equals(uri.getScheme()) ? 443 : 80) : uri.getPort();
    }

    public boolean isInternal(String value) {
        URI uri = parse(value);
        return uri != null && home.getScheme().equals(uri.getScheme())
                && home.getHost().equalsIgnoreCase(uri.getHost()) && port(home) == port(uri);
    }

    public static boolean isExternalWebLink(String value) { return parse(value) != null; }

    /** Only these packaged files may be served from the app-owned HTTPS origin. */
    public static String weatherAsset(String value) {
        URI uri = parse(value);
        if (uri == null || !"https".equals(uri.getScheme()) || !"appassets.androidplatform.net".equals(uri.getHost())
                || port(uri) != 443 || uri.getRawQuery() != null || uri.getRawFragment() != null) return null;
        switch (uri.getRawPath()) {
            case "/weather": return "weather.html";
            case "/weather.css": return "weather.css";
            case "/weather.js": return "weather.js";
            case "/weather-view.js": return "weather-view.js";
            case "/weather-service.js": return "weather-service.js";
            case "/weather-location.js": return "weather-location.js";
            default: return null;
        }
    }

    public String origin() {
        return home.getScheme() + "://" + home.getRawAuthority();
    }
}
