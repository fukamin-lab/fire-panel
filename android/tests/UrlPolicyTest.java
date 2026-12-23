import local.fukamin.firedesk.UrlPolicy;

public final class UrlPolicyTest {
    private static void require(boolean value) { if (!value) throw new AssertionError(); }
    public static void main(String[] arguments) {
        UrlPolicy local = new UrlPolicy("http://192.168.1.10:18480/weather");
        require(local.isInternal("http://192.168.1.10:18480/weather#today"));
        require(!local.isInternal("http://192.168.1.10:18481/weather"));
        require(!local.isInternal("http://192.168.1.100:18480/weather"));
        require(!local.isInternal("https://192.168.1.10:18480/weather"));
        require(!local.isInternal("http://user@192.168.1.10:18480/weather"));
        UrlPolicy privateSite = new UrlPolicy("https://example.invalid:8444/");
        require(privateSite.isInternal("https://EXAMPLE.invalid:8444/deck"));
        require(!privateSite.isInternal("https://example.invalid.attacker.invalid:8444/"));
        require(!privateSite.isInternal("https://example.invalid/"));
        for (String url : new String[]{"javascript:alert(1)","file:///data/private","content://storage/item","intent://somewhere","data:text/html,x","https://user:password@example.invalid/","http://example.invalid\\@evil.invalid/"}) {
            require(!UrlPolicy.isExternalWebLink(url));
        }
        require(UrlPolicy.isExternalWebLink("https://open-meteo.com/"));
        require("weather.html".equals(UrlPolicy.weatherAsset("https://appassets.androidplatform.net/weather")));
        require("weather-service.js".equals(UrlPolicy.weatherAsset("https://appassets.androidplatform.net/weather-service.js")));
        require("weather-location.js".equals(UrlPolicy.weatherAsset("https://appassets.androidplatform.net/weather-location.js")));
        for (String url : new String[]{"https://appassets.androidplatform.net/entry.json", "https://appassets.androidplatform.net/../entry.json",
                "https://appassets.androidplatform.net/%77eather", "https://appassets.androidplatform.net/weather?file=entry.json",
                "https://appassets.androidplatform.net:8444/weather", "https://user@appassets.androidplatform.net/weather",
                "http://appassets.androidplatform.net/weather", "https://other.invalid/weather"}) require(UrlPolicy.weatherAsset(url) == null);
        System.out.println("URL origin and scheme boundaries: PASS");
    }
}
