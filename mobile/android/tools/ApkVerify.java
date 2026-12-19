import com.android.apksig.ApkVerifier;
import java.io.File;
import java.io.InputStream;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.HexFormat;

/** Read-only release verification. Never loads a signing key or password. */
public final class ApkVerify {
    private static final String ORIGINAL_CERTIFICATE =
        "1d49b33c2c3039c1c7f3849d91a7890e81616211df9a4958dc470584acc1ff50";

    public static void main(String[] args) throws Exception {
        if (args.length != 1) throw new IllegalArgumentException("Usage: ApkVerify release.apk");
        File apk = new File(args[0]);
        if (!apk.isFile()) throw new IllegalArgumentException("APK file is missing");
        ApkVerifier.Result result = new ApkVerifier.Builder(apk).build().verify();
        if (!result.isVerified()) throw new IllegalStateException("APK signature rejected: " + result.getAllErrors());
        if (!result.isVerifiedUsingV2Scheme() && !result.isVerifiedUsingV3Scheme())
            throw new IllegalStateException("APK has no verified v2 or v3 signature");
        if (result.getSignerCertificates().size() != 1)
            throw new IllegalStateException("Expected one GSCO release signer");
        String certificate = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
            .digest(result.getSignerCertificates().get(0).getEncoded()));
        if (!ORIGINAL_CERTIFICATE.equals(certificate))
            throw new IllegalStateException("APK is not signed by the original GSCO release certificate");
        MessageDigest hash = MessageDigest.getInstance("SHA-256");
        try (InputStream input = Files.newInputStream(apk.toPath())) {
            byte[] buffer = new byte[65536];
            for (int count; (count = input.read(buffer)) != -1;) hash.update(buffer, 0, count);
        }
        System.out.println("{\"schemaVersion\":1,\"signatureVerified\":true,\"certificateSha256\":\""
            + certificate + "\",\"sizeBytes\":" + apk.length() + ",\"sha256\":\""
            + HexFormat.of().formatHex(hash.digest()) + "\",\"v2\":" + result.isVerifiedUsingV2Scheme()
            + ",\"v3\":" + result.isVerifiedUsingV3Scheme() + "}");
    }
}
