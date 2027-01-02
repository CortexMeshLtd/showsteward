Feature: Music labelled "Do not stream"

  Background:
    Given my music is in every scene in OBS
    And I have these songs:
      | song        | label          | from                     |
      | First Light | Play on stream | the folder "My music"    |
      | Quiet Hours | Do not stream  | the folder "Just for me" |
      | Night Drive | Do not stream  | the folder "Just for me" |
      | Open Road   | Play on stream | the folder "My music"    |

  @core @9t/do-not-stream-off-air @9t/do-not-stream-while-live @music/plays-again-off-air
  Scenario: Only I hear a "Do not stream" track, and it waits while I am live
    Given I am not live
    When I play "Quiet Hours"
    Then I can hear "Quiet Hours"
    And viewers hear nothing
    When my stream starts
    And I play "First Light"
    And I put "Quiet Hours" up next
    And I put "Open Road" up next after it
    And "First Light" ends
    Then viewers can hear "Open Road"
    And up next are:
      | song        |
      | Quiet Hours |
    When my stream ends
    And I press "Play"
    And "Open Road" ends
    Then I can hear "Quiet Hours"
    And viewers hear nothing

  @core @music/do-not-stream-by-hand @music/picked-from-mixed-album
  Scenario: Playing one for myself while I am live doesn't let the others through
    Given I have these songs:
      | song       | album | label          | from                                  |
      | Late Bus   | Mixed | Do not stream  | the folder "Just for me"              |
      | Low Tide   | Mixed | Do not stream  | the folder "Just for me"              |
      | Night Boat | Mixed | Play on stream | the folder "Just for me\For my stream" |
    And I am live
    When I play the album "Mixed" from "Late Bus"
    Then I can hear "Late Bus"
    And viewers hear nothing
    And I am told '"Late Bus" is labelled "Do not stream", so only you hear it.'
    When "Late Bus" ends
    Then viewers can hear "Night Boat"
    And I can hear "Night Boat"

  @core @9t/send-music-off @36a/send-music-switch @music/labelled-while-playing
  Scenario: Keeping what is playing to myself, and sharing it again
    Given I am live
    And viewers can hear "Open Road"
    When I label "Open Road" "Do not stream"
    Then viewers hear nothing
    And I can hear "Open Road" without a break
    When I label "Open Road" "Play on stream"
    Then viewers and I hear "Open Road" at the same place
    When I turn off "Send music to stream"
    Then viewers hear nothing
    And I can hear "Open Road" without a break
    When I turn on "Send music to stream"
    Then viewers and I hear "Open Road" at the same place

  @core @music/only-do-not-stream-left
  Scenario: The music stops when only "Do not stream" tracks are left
    Given I am live
    And "Starter music" is off
    And "Open Road" is playing
    And I removed the folder "My music" from ShowSteward
    When "Open Road" ends
    Then viewers hear nothing
    And I am told:
      | words                                                                                            |
      | Everything left to play is labelled "Do not stream", so the music has stopped while you're live. |
