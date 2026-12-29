import Foundation

public struct LatLon: Equatable, Sendable {
    public var lat: Double
    public var lon: Double
    public init(lat: Double, lon: Double) {
        self.lat = lat
        self.lon = lon
    }
}

public struct GeohashCell: Equatable, Sendable {
    public var lat: Double
    public var lon: Double
    public var latErr: Double
    public var lonErr: Double
}

private let base32 = Array("0123456789bcdefghjkmnpqrstuvwxyz")

public enum Geo {
    public static func encodeGeohash(lat: Double, lon: Double, precision: Int) throws -> String {
        guard lat.isFinite, lon.isFinite else { throw GeoError.invalidCoordinates }
        guard (1 ... 12).contains(precision) else { throw GeoError.badPrecision }
        var latMin = -90.0, latMax = 90.0, lonMin = -180.0, lonMax = 180.0
        var hash = ""
        var bit = 0, ch = 0, even = true
        while hash.count < precision {
            if even {
                let mid = (lonMin + lonMax) / 2
                if lon >= mid { ch = (ch << 1) | 1; lonMin = mid } else { ch <<= 1; lonMax = mid }
            } else {
                let mid = (latMin + latMax) / 2
                if lat >= mid { ch = (ch << 1) | 1; latMin = mid } else { ch <<= 1; latMax = mid }
            }
            even.toggle()
            bit += 1
            if bit == 5 {
                hash.append(base32[ch])
                bit = 0
                ch = 0
            }
        }
        return hash
    }

    public static func decodeGeohash(_ hash: String) throws -> GeohashCell {
        var latMin = -90.0, latMax = 90.0, lonMin = -180.0, lonMax = 180.0
        var even = true
        for c in hash.lowercased() {
            guard let idx = base32.firstIndex(of: c) else { throw GeoError.invalidCharacter }
            let value = base32.distance(from: base32.startIndex, to: idx)
            for n in stride(from: 4, through: 0, by: -1) {
                let bitOn = (value >> n) & 1 == 1
                if even {
                    let mid = (lonMin + lonMax) / 2
                    if bitOn { lonMin = mid } else { lonMax = mid }
                } else {
                    let mid = (latMin + latMax) / 2
                    if bitOn { latMin = mid } else { latMax = mid }
                }
                even.toggle()
            }
        }
        return GeohashCell(
            lat: (latMin + latMax) / 2,
            lon: (lonMin + lonMax) / 2,
            latErr: (latMax - latMin) / 2,
            lonErr: (lonMax - lonMin) / 2
        )
    }

    public static func isGeohash(_ value: String) -> Bool {
        (1 ... 12).contains(value.count) && value.lowercased().allSatisfy { base32.contains($0) }
    }

    public static func geohashPrefixes(_ hash: String, min: Int = 2) -> [String] {
        let start = max(1, min)
        guard start <= hash.count else { return [] }
        return (start ... hash.count).map { String(hash.prefix($0)) }
    }

    public static func fuzzLocation(lat: Double, lon: Double, precision: Int) throws -> (geohash: String, centre: LatLon) {
        let geohash = try encodeGeohash(lat: lat, lon: lon, precision: precision)
        let cell = try decodeGeohash(geohash)
        return (geohash, LatLon(lat: cell.lat, lon: cell.lon))
    }

    public static func cellRadiusKm(_ precision: Int) -> Double {
        let table = [2500.0, 630, 78, 20, 2.4, 0.61, 0.076, 0.019, 0.0024, 0.0006, 0.000074, 0.000019]
        let i = min(max(precision, 1), 12) - 1
        return table[i]
    }
}

public enum GeoError: Error {
    case invalidCoordinates
    case badPrecision
    case invalidCharacter
}
