Feature: Plex tracks that have to be converted first

  Background:
    Given "Tidewater" from Plex has to be converted as it plays
    And only its first minute has been converted

  @screen @36b/plex-converting-play-skip @music/plex-skip-waits
  Scenario: The track plays before all of it is here, and I skip further on
    Given I am on the Queue page
    When I play "Tidewater"
    Then I can hear "Tidewater" from 0:00
    And it never stops to wait for the rest
    When I move the position to 2:00
    Then I can hear "Tidewater" without a break
    When the rest has been converted
    Then "Tidewater" is at 2:00

  @screen @36b/plex-converting-late-page
  Scenario: OBS opens in the middle of the track
    Given I can hear "Tidewater" from 0:30
    When OBS opens
    And 5 seconds pass
    Then viewers hear nothing
    When the rest has been converted
    Then viewers and I hear "Tidewater" at the same place
