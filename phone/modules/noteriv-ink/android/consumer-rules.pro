# libonyx_pen_touch_reader links to this class and its members by name.
-keep class com.onyx.android.sdk.pen.RawInputReader { *; }

# Digital Ink brings in WorkManager 2.7.0. Its Room 2.2.5 implementation
# derives WorkDatabase_Impl from the database class name and instantiates it
# through reflection, which the release shrinker cannot follow.
-keepnames class androidx.work.impl.WorkDatabase
-keep class androidx.work.impl.WorkDatabase_Impl { public <init>(); }

# Joda-Time's optional string-conversion annotations.
-dontwarn org.joda.convert.FromString
-dontwarn org.joda.convert.ToString

# SLF4J falls back to its no-op logger when no binding is installed.
-dontwarn org.slf4j.impl.StaticLoggerBinder
-dontwarn org.slf4j.impl.StaticMDCBinder
-dontwarn org.slf4j.impl.StaticMarkerBinder


# ComponentDiscovery instantiates these manifest-named classes reflectively.
# Retain their constructors explicitly in release builds using R8 full mode.
-keep class com.google.mlkit.common.internal.CommonComponentRegistrar { public <init>(); }
-keep class com.google.mlkit.vision.digitalink.recognition.internal.DigitalInkRecognitionRegistrar { public <init>(); }
