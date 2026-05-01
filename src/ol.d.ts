/**
 * Type declarations for OpenLayers 10 loaded as global `ol` from CDN.
 * Only declares the subset of the API used by this application.
 */

declare namespace ol {
    class Map {
        constructor(options: {
            target: HTMLElement;
            layers: layer.BaseLayer[];
            view: View;
        });
        updateSize(): void;
        getView(): View;
        addLayer(layer: layer.BaseLayer): void;
        removeLayer(layer: layer.BaseLayer): void;
        addInteraction(interaction: interaction.Interaction): void;
        removeInteraction(interaction: interaction.Interaction): void;
        on(type: string, listener: (evt: any) => void): void;
        un(type: string, listener: (evt: any) => void): void;
    }

    class Collection<T = any> {
        constructor(items?: T[]);
        getArray(): T[];
    }

    class View {
        constructor(options: {
            projection?: string;
            center?: [number, number];
            zoom?: number;
            minZoom?: number;
            maxZoom?: number;
        });
        getCenter(): [number, number];
        getZoom(): number;
        setCenter(center: [number, number]): void;
        setZoom(zoom: number): void;
        fit(extent: number[], options?: { padding?: number[]; duration?: number }): void;
    }

    class Feature {
        constructor(geometry?: geom.Geometry);
        getGeometry(): geom.Geometry | undefined;
        get(key: string): any;
        set(key: string, value: any): void;
        getId(): string | number | undefined;
        getExtent(): number[];
    }

    namespace layer {
        class BaseLayer {}

        class WebGLTile extends BaseLayer {
            constructor(options: {
                source: source.WMTS;
                extent?: number[];
                style: {
                    variables: Record<string, number>;
                    color: any[];
                };
            });
            setSource(source: source.WMTS): void;
            updateStyleVariables(vars: Record<string, number>): void;
        }

        class Vector extends BaseLayer {
            constructor(options: {
                source: source.Vector;
                style: style.Style | ((feature: Feature) => style.Style);
                visible?: boolean;
            });
            setVisible(visible: boolean): void;
            getVisible(): boolean;
        }
    }

    namespace source {
        class WMTS {
            constructor(options: {
                url: string;
                layer: string;
                matrixSet: string;
                format: string;
                projection: string;
                tileGrid: tilegrid.WMTS;
                style: string;
                crossOrigin: string;
                tileLoadFunction?: (tile: ImageTile, src: string) => void;
            });
        }

        class Vector {
            constructor();
            clear(): void;
            addFeatures(features: Feature[]): void;
            addFeature(feature: Feature): void;
            removeFeature(feature: Feature): void;
        }
    }

    namespace tilegrid {
        class WMTS {
            constructor(options: {
                origin: [number, number];
                resolutions: number[];
                matrixIds: string[];
                tileSize: number;
            });
        }
    }

    namespace geom {
        class Geometry {
            getType(): string;
            getExtent(): number[];
        }

        class Point extends Geometry {
            constructor(coordinates: [number, number]);
            getCoordinates(): [number, number];
            setCoordinates(coordinates: [number, number]): void;
        }

        class LineString extends Geometry {
            constructor(coordinates: [number, number][]);
        }

        class Polygon extends Geometry {
            constructor(coordinates: [number, number][][]);
            getInteriorPoint(): Point;
            static fromExtent(extent: number[]): Polygon;
        }
    }

    namespace style {
        class Style {
            constructor(options?: {
                stroke?: Stroke;
                fill?: Fill;
                image?: Image;
                text?: Text;
                geometry?: (feature: Feature) => geom.Geometry;
            });
            clone(): Style;
            getText(): Text;
        }

        class Stroke {
            constructor(options: {
                color: string;
                width: number;
                lineDash?: number[];
            });
        }

        class Fill {
            constructor(options: { color: string });
        }

        class Image {}

        class Circle extends Image {
            constructor(options: {
                radius: number;
                fill?: Fill;
                stroke?: Stroke;
            });
        }

        class Text {
            constructor(options?: {
                text?: string;
                font?: string;
                fill?: Fill;
                stroke?: Stroke;
                offsetY?: number;
            });
            setText(text: string): void;
        }
    }

    namespace format {
        class GeoJSON {
            readFeatures(source: object | string): Feature[];
        }
    }

    namespace extent {
        function getCenter(extent: number[]): [number, number];
    }

    namespace interaction {
        class Interaction {}

        class Translate extends Interaction {
            constructor(options: {
                features?: Collection<Feature>;
                layers?: layer.BaseLayer[];
            });
            on(type: string, listener: (evt: any) => void): void;
        }
    }

    interface ImageTile {
        getTileCoord(): [number, number, number];
        getImage(): HTMLImageElement;
    }
}
