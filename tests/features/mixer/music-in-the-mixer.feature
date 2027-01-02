Feature: Music in the mixer

  Background:
    Given the mixer is on
    And the program "Spotify" is making sound

  @core @90/music-apps
  Scenario: A music app sits beside ShowSteward's own music
    Given viewers can hear "Tidewater" at 45
    And "Music" is at 40 in my headphones
    When I choose "Spotify" as a music app in the mixer
    Then viewers can hear "Spotify" at 45
    And viewers can hear "Tidewater" at 45
    And Windows has "Spotify" at 40
    When I set "Music" to 30 in my headphones
    Then Windows has "Spotify" at 30
    And viewers can hear "Spotify" at 45
    When I set "Spotify" to 25 in Windows
    Then "Music" is at 25 in my headphones
    When I turn on "Exclude music from VODs"
    Then "Tidewater" is kept out of my VODs
    And "Spotify" is kept out of my VODs
    When I turn off "Exclude music from VODs"
    Then "Tidewater" is in my VODs
    And "Spotify" is in my VODs

  @core @90/followed-app-is-music
  Scenario: An app I follow is music by itself, and is never heard twice
    When I follow "Spotify" on Music's Sources page
    Then "Spotify" is on the Music row
    And viewers can hear "Spotify"
    When I stop following "Spotify" on Music's Sources page
    Then "Spotify" isn't on the Music row
    And viewers can't hear "Spotify"
    When I add "Spotify" to the mixer
    And I follow "Spotify" on Music's Sources page
    Then "Spotify" isn't on the Music row
    And viewers hear "Spotify" only once

  @core @90/split-and-vods
  Scenario: Splitting the music and keeping it out of my VODs belong together
    Given "Split music channel" is on
    And "Exclude music from VODs" is on
    And viewers can hear "Tidewater" at 45
    When I turn off "Split music channel"
    Then "Exclude music from VODs" is off
    And "Tidewater" comes from ShowSteward Mix in OBS
    And ShowSteward Music is silent in OBS
    When I turn on "Exclude music from VODs"
    Then "Split music channel" is on
    And "Exclude music from VODs" is on
