package ai.renaissancemind.bottega.nativecontrols

import android.app.Activity
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.text.format.DateFormat
import androidx.annotation.RequiresApi
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.net.URI
import kotlin.concurrent.thread

class T3NativeControlsModule : Module() {
  private var filePreviewPromise: Promise? = null
  private var folderPromise: Promise? = null
  private var folderMaxFiles = 1

  @Suppress("TooGenericExceptionCaught") // Clear the pending promise before rethrowing.
  private fun pickFolder(maxFiles: Int, promise: Promise) {
    val activity = appContext.currentActivity ?: error("The app is not active.")
    check(folderPromise == null) { "A folder picker is already open." }
    folderPromise = promise
    folderMaxFiles = maxFiles
    try {
      activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), 7344)
    } catch (error: Exception) {
      folderPromise = null
      throw error
    }
  }

  @Suppress("TooGenericExceptionCaught") // Clear the pending promise before rethrowing.
  private fun openFile(uri: String, mimeType: String, promise: Promise) {
    check(filePreviewPromise == null) { "A document viewer is already open." }
    val activity = appContext.currentActivity ?: error("The app is not active.")
    val file = File(URI(uri)).canonicalFile
    require(file.isFile) { "The file is no longer available." }
    val contentUri = FileProvider.getUriForFile(
      activity,
      "${activity.packageName}.FileSystemFileProvider",
      file
    )
    val intent = Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(contentUri, mimeType)
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    filePreviewPromise = promise
    try {
      activity.startActivityForResult(intent, 7343)
    } catch (error: Exception) {
      filePreviewPromise = null
      throw error
    }
  }

  // Settle the promise even when a document provider fails.
  @Suppress("TooGenericExceptionCaught")
  private fun finishFolderSelection(resultCode: Int, tree: Uri?) {
    val pending = folderPromise ?: return
    folderPromise = null
    if (resultCode != Activity.RESULT_OK || tree == null) {
      pending.resolve(null)
      return
    }
    val context = appContext.reactContext
    val maxFiles = folderMaxFiles
    thread {
      try {
        pending.resolve(copyFolderToCache(requireNotNull(context), tree, maxFiles))
      } catch (error: Exception) {
        pending.reject(error)
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("T3NativeControls")

    // React Native sets this once, at launch, from the system theme rather than the app's.
    AsyncFunction("setNavigationBarStyle") { light: Boolean ->
      // Below Android 10, React Native paints the navigation bar color itself.
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return@AsyncFunction
      val window = appContext.currentActivity?.window ?: return@AsyncFunction
      val controller = WindowCompat.getInsetsController(window, window.decorView)
      controller.isAppearanceLightNavigationBars = light
    }.runOnQueue(Queues.MAIN)

    Function("is24HourFormat") {
      val context = appContext.reactContext ?: error("The app is not active.")
      DateFormat.is24HourFormat(context)
    }

    AsyncFunction("pickFolder") { maxFiles: Int, promise: Promise ->
      pickFolder(maxFiles, promise)
    }

    AsyncFunction("annotateImage") {
        uri: String,
        strokes: List<Map<String, Any>>,
        outputName: String
      ->
      val context = appContext.reactContext ?: error("The app is not active.")
      annotateImageToCache(context, uri, strokes, outputName)
    }

    AsyncFunction("generateDpopKey") { T3DpopKeys.generate() }

    AsyncFunction("dpopKeyMatches") { privateKey: ByteArray, publicKey: ByteArray ->
      T3DpopKeys.matches(privateKey, publicKey)
    }

    AsyncFunction("signDpop") { key: ByteArray, input: ByteArray -> T3DpopKeys.sign(key, input) }

    AsyncFunction("openFile") { uri: String, mimeType: String, promise: Promise ->
      openFile(uri, mimeType, promise)
    }

    AsyncFunction("saveImageToLibrary") { uri: String, mimeType: String, name: String ->
      val context = appContext.reactContext ?: error("The app is not active.")
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        saveImageToPictures(context, Uri.parse(uri), mimeType, name)
      } else {
        error("Saving images needs Android 10 or later.")
      }
    }

    OnActivityResult { _, (requestCode, resultCode, data) ->
      if (requestCode == 7343) {
        filePreviewPromise?.resolve(null)
        filePreviewPromise = null
      }
      if (requestCode == 7344) finishFolderSelection(resultCode, data?.data)
    }

    Function("getShowcasePairingUrl") {
      appContext.currentActivity?.intent?.getStringExtra("showcasePairingUrl")
    }

    Function("getShowcaseScene") {
      val storedScene = appContext.reactContext
        ?.filesDir
        ?.resolve("t3-showcase-scene")
        ?.takeIf { it.isFile }
        ?.readText()
        ?.trim()
        ?.takeIf { it.isNotEmpty() }
      storedScene ?: appContext.currentActivity?.intent?.getStringExtra("showcaseScene")
    }

    // The palette is fixed for the whole capture, so it only ever arrives as a
    // launch extra — unlike the scene, which the runner rewrites in place.
    Function("getShowcaseTheme") {
      appContext.currentActivity?.intent?.getStringExtra("showcaseTheme")
    }

    Function("prepareShowcaseCapture") {
      // Android app data is cleared by the host runner before launch.
    }

    Function("markShowcaseReady") { scene: String ->
      appContext.reactContext
        ?.filesDir
        ?.resolve("t3-showcase-ready")
        ?.writeText(scene)
    }
  }
}

// Android 10+ lets apps add their own media without a storage permission.
@RequiresApi(Build.VERSION_CODES.Q)
private fun saveImageToPictures(context: Context, source: Uri, mimeType: String, name: String) {
  val resolver = context.contentResolver
  val values = ContentValues().apply {
    put(MediaStore.Images.Media.DISPLAY_NAME, name)
    put(MediaStore.Images.Media.MIME_TYPE, mimeType)
    put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/Bottega")
    put(MediaStore.Images.Media.IS_PENDING, 1)
  }
  val target = resolver.insert(
    MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY),
    values
  ) ?: error("Could not create the image in Pictures.")
  runCatching {
    val input = resolver.openInputStream(source) ?: error("The image is no longer available.")
    input.use { from ->
      val output = resolver.openOutputStream(target) ?: error("Could not write the image.")
      output.use { from.copyTo(it) }
    }
    resolver.update(
      target,
      ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) },
      null,
      null
    )
  }.onFailure { resolver.delete(target, null, null) }.getOrThrow()
}
