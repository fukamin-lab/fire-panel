import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.File;
import java.io.FileInputStream;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.Collections;

public final class SignApk {
    public static void main(String[] args) throws Exception {
        char[] password = System.getenv("FIRE_DESK_SIGNING_PASSWORD").toCharArray();
        KeyStore store = KeyStore.getInstance("PKCS12");
        try (FileInputStream input = new FileInputStream(args[0])) { store.load(input, password); }
        X509Certificate certificate = (X509Certificate) store.getCertificate("fire-desk");
        ApkSigner.SignerConfig config = new ApkSigner.SignerConfig.Builder("fire-desk",
            (PrivateKey) store.getKey("fire-desk", password), Collections.singletonList(certificate)).build();
        new ApkSigner.Builder(Collections.singletonList(config)).setInputApk(new File(args[1]))
            .setOutputApk(new File(args[2])).setMinSdkVersion(26)
            .setV1SigningEnabled(true).setV2SigningEnabled(true).setV3SigningEnabled(true).build().sign();
        ApkVerifier.Result result = new ApkVerifier.Builder(new File(args[2])).setMinCheckedPlatformVersion(26).build().verify();
        if (!result.isVerified() || !result.isVerifiedUsingV2Scheme() || result.getSignerCertificates().size() != 1
            || !result.getSignerCertificates().get(0).equals(certificate)) throw new IllegalStateException("APK signature verification failed");
        System.out.println("Verified APK signature; certificate SHA-256 "
            + java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded())));
    }
}
