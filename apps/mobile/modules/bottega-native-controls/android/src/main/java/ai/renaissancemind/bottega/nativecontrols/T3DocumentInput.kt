package ai.renaissancemind.bottega.nativecontrols

import android.content.ContentResolver
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.media.ExifInterface
import android.net.Uri
import android.provider.DocumentsContract
import java.io.ByteArrayInputStream
import java.io.File
import java.util.UUID

private const val FOLDER_MIME = DocumentsContract.Document.MIME_TYPE_DIR

internal fun copyFolderToCache(context: Context, tree: Uri, maxFiles: Int): Map<String, Any> {
  val resolver = context.contentResolver
  val rootId = DocumentsContract.getTreeDocumentId(tree)
  val rootName = queryName(resolver, tree) ?: "Folder"
  val directory = File(context.cacheDir, "T3Folders/${UUID.randomUUID()}")
  check(directory.mkdirs()) { "Could not create the folder import cache." }
  val files = mutableListOf<Map<String, Any>>()

  fun copyTree(documentId: String, relative: String): Boolean =
    visitChildren(resolver, tree, documentId) { child ->
      val path = "$relative/${child.name}"
      when {
        files.size >= maxFiles -> false
        child.mimeType == FOLDER_MIME -> copyTree(child.id, path)
        else -> {
          files.add(child.copyTo(resolver, tree, directory, path))
          true
        }
      }
    }

  val completed = copyTree(rootId, rootName)
  return mapOf("files" to files, "truncated" to !completed)
}

private data class ChildDocument(
  val id: String,
  val name: String,
  val mimeType: String,
  val size: Long?
) {
  fun copyTo(
    resolver: ContentResolver,
    tree: Uri,
    directory: File,
    path: String
  ): Map<String, Any> {
    val source = DocumentsContract.buildDocumentUriUsingTree(tree, id)
    val destination = File(directory, path)
    destination.parentFile?.mkdirs()
    resolver.openInputStream(source)?.use { input ->
      destination.outputStream().use { output -> input.copyTo(output) }
    } ?: error("Could not read $name.")
    return mapOf(
      "uri" to destination.toURI().toString(),
      "name" to path,
      "mimeType" to mimeType,
      "sizeBytes" to (size ?: destination.length())
    )
  }
}

private fun visitChildren(
  resolver: ContentResolver,
  tree: Uri,
  parent: String,
  visit: (ChildDocument) -> Boolean
): Boolean {
  val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parent)
  resolver.query(children, null, null, null, null)?.use { cursor ->
    val id = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
    val name = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
    val mime = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_MIME_TYPE)
    val size = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_SIZE)
    while (cursor.moveToNext()) {
      val child = ChildDocument(
        cursor.getString(id),
        safeDocumentName(cursor.getString(name)),
        cursor.getString(mime) ?: "application/octet-stream",
        if (cursor.isNull(size)) null else cursor.getLong(size)
      )
      if (!visit(child)) return false
    }
  }
  return true
}

internal fun annotateImageToCache(
  context: Context,
  uri: String,
  strokes: List<Map<String, Any>>,
  outputName: String
): Map<String, Any> {
  val resolver = context.contentResolver
  val bytes = resolver.openInputStream(Uri.parse(uri))?.use { it.readBytes() }
    ?: error("The image is no longer available.")
  val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
    ?: error("The image could not be decoded.")
  val source = orientBitmap(decoded, bytes)
  val output = Bitmap.createBitmap(source.width, source.height, Bitmap.Config.ARGB_8888)
  val canvas = Canvas(output)
  canvas.drawBitmap(source, 0f, 0f, null)
  strokes.forEach { drawStroke(canvas, it) }
  val directory = File(context.cacheDir, "T3Annotations").apply { mkdirs() }
  val destination = File(directory, "${UUID.randomUUID()}-${safeDocumentName(outputName)}.png")
  destination.outputStream().use { outputStream ->
    output.compress(Bitmap.CompressFormat.PNG, 100, outputStream)
  }
  if (source !== decoded) source.recycle()
  decoded.recycle()
  return mapOf(
    "uri" to destination.toURI().toString(),
    "mimeType" to "image/png",
    "sizeBytes" to destination.length()
  )
}

private fun drawStroke(canvas: Canvas, stroke: Map<String, Any>) {
  val rawPoints = stroke["points"] as? List<*> ?: return
  if (rawPoints.isEmpty()) return
  val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.parseColor(stroke["color"] as? String ?: "#FF3B30")
    style = Paint.Style.STROKE
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
    strokeWidth = (canvas.width * number(stroke["width"], 0.006)).toFloat().coerceAtLeast(1f)
  }
  val points = rawPoints.mapNotNull { raw ->
    (raw as? Map<*, *>)?.let { point ->
      Pair(number(point["x"], 0.0), number(point["y"], 0.0))
    }
  }
  if (points.size == 1) {
    canvas.drawCircle(
      (points[0].first * canvas.width).toFloat(),
      (points[0].second * canvas.height).toFloat(),
      paint.strokeWidth / 2,
      paint
    )
  } else {
    val path = Path()
    points.forEachIndexed { index, point ->
      val x = (point.first * canvas.width).toFloat()
      val y = (point.second * canvas.height).toFloat()
      if (index == 0) path.moveTo(x, y) else path.lineTo(x, y)
    }
    canvas.drawPath(path, paint)
  }
}

private fun queryName(resolver: android.content.ContentResolver, uri: Uri): String? =
  resolver.query(uri, null, null, null, null)?.use { cursor ->
    if (!cursor.moveToFirst()) return@use null
    cursor.getString(cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DISPLAY_NAME))
  }

private fun safeDocumentName(value: String?): String =
  (value ?: "file").replace(Regex("[/\\\\]"), "-").ifBlank { "file" }

private fun number(value: Any?, fallback: Double): Double =
  (value as? Number)?.toDouble() ?: fallback

private fun orientBitmap(source: Bitmap, bytes: ByteArray): Bitmap {
  val exif = ExifInterface(ByteArrayInputStream(bytes))
  val matrix = Matrix()
  when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
    ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.preScale(-1f, 1f)
    ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
    ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.preScale(1f, -1f)
    ExifInterface.ORIENTATION_TRANSPOSE -> matrix.postRotate(90f)
    ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
    ExifInterface.ORIENTATION_TRANSVERSE -> matrix.postRotate(270f)
    ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
  }
  if (matrix.isIdentity) return source
  return Bitmap.createBitmap(source, 0, 0, source.width, source.height, matrix, true)
}
