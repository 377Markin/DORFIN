from fastapi import APIRouter, HTTPException, status, Depends
from app.schemas.ai import VideoAnalysisRequest
from app.services.ai.analyzer import DORFINMotionAnalyzer

router = APIRouter(
    prefix="/ai",
    tags=["Artificial Intelligence"]
)

def get_motion_analyzer() -> DORFINMotionAnalyzer:
    """Proveedor de dependencia para el analizador cinemático."""
    return DORFINMotionAnalyzer()

@router.post("/analyze", status_code=status.HTTP_200_OK)
async def analyze_exercise_video(
    payload: VideoAnalysisRequest,
    analyzer: DORFINMotionAnalyzer = Depends(get_motion_analyzer)
):
    """
    Endpoint Premium de DORFIN.
    Recibe el flujo secuencial de coordenadas de pose extraídas por la PWA
    y devuelve el análisis biomecánico, conteo de repeticiones y feedback técnico.
    """
    if not payload.frames:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El flujo de fotogramas (frames) no puede estar vacío."
        )
        
    try:
        # Ejecutar el motor de análisis matemático sobre los datos de pose
        resultado_analisis = analyzer.procesar_analisis_completo(payload.frames)
        return resultado_analisis
        
    except Exception as e:
        # Protegemos la estabilidad de la app ante fallos de cálculo matemático flotante
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error interno al procesar la biomecánica del video: {str(e)}"
        )