import BinCore
import CoreLocation
import Foundation

final class Locator: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var onLabel: ((String) -> Void)?
    private(set) var geohash: String?
    private let maxError: CLLocationAccuracy = 500

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
    }

    func start(onLabel: @escaping (String) -> Void) {
        self.onLabel = onLabel
        manager.requestWhenInUseAuthorization()
        manager.startUpdatingLocation()
        onLabel("Locating…")
    }

    func stop() { manager.stopUpdatingLocation() }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let loc = locations.last else { return }
        if loc.horizontalAccuracy <= 0 || loc.horizontalAccuracy > maxError {
            onLabel?("Location too rough")
            return
        }
        if let fuzz = try? Geo.fuzzLocation(lat: loc.coordinate.latitude, lon: loc.coordinate.longitude, precision: 7) {
            geohash = fuzz.geohash
            onLabel?("On map ±\(Int(loc.horizontalAccuracy.rounded())) m")
        }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let denied = (error as? CLError)?.code == .denied
        onLabel?(denied ? "Location permission is off" : "No location")
    }
}
