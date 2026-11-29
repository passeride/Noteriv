# libonyx_pen_touch_reader links to this class and its members by name.
-keep class com.onyx.android.sdk.pen.RawInputReader { *; }

# Joda-Time's optional string-conversion annotations.
-dontwarn org.joda.convert.FromString
-dontwarn org.joda.convert.ToString

# SLF4J falls back to its no-op logger when no binding is installed.
-dontwarn org.slf4j.impl.StaticLoggerBinder
-dontwarn org.slf4j.impl.StaticMDCBinder
-dontwarn org.slf4j.impl.StaticMarkerBinder
