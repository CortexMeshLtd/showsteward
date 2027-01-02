Feature: Connecting my Plex server

  @screen @36/connect-plex @music/plex-pick-a-server @music/plex-pick-libraries @music/plex-stop-signing-in
  Scenario: Connecting Plex, from the code to my libraries
    Given Plex isn't connected
    And I am on the Connect Plex page
    When I press "Connect Plex"
    Then "plex.tv" opens in my browser
    And the page has a code of 5 groups of 5 characters, to compare with Plex's
    When I press "Stop signing in"
    Then I can press "Connect Plex"
    And Plex isn't connected
    When I press "Connect Plex"
    And I approve ShowSteward on Plex
    Then the page says "Pick a server"
    And "Attic" says "3 music libraries"
    When I press "Use Attic"
    And I add these Plex libraries:
      | library          | label          |
      | Music            | Do not stream  |
      | Picks for stream | Play on stream |
    Then the page says "Plex is connected"
    And "Music" is labelled "Do not stream"
    And "Picks for stream" is labelled "Play on stream"

  @core @music/plex-code-runs-out @music/plex-approved-too-late @music/plex-website-away
  Scenario: A Plex sign-in that comes to nothing
    Given Plex isn't connected
    When I press "Connect Plex"
    And 30 minutes pass
    Then I am told "The code ran out before it was approved. Start again to get a new one."
    And Plex isn't connected
    When I press "Connect Plex"
    And I press "Stop signing in"
    And I approve ShowSteward on Plex
    Then Plex isn't connected
    When Plex can't be reached
    And I press "Connect Plex"
    Then I am told "ShowSteward can't reach Plex's website. Check your internet connection and try again."

  @screen @36/plex-sign-out @78a/sign-out-device-note
  Scenario: Signing out of Plex asks first
    Given Plex is connected
    And I am on the Sources page
    When I press "Sign out" on "Plex"
    Then I am asked "Sign out of Plex?"
    And the page says:
      | words                                                                                                                    |
      | Your local music is not affected.                                                                                        |
      | ShowSteward stays on your Plex account's list of devices. To take it off, remove it under Authorized Devices on plex.tv. |
    When I answer "Stay signed in"
    Then Plex is connected
    When I press "Sign out" on "Plex"
    And I answer "Sign out"
    Then I can press "Connect Plex"

  @core @music/plex-tracks-arrive @music/plex-signed-out
  Scenario: Plex music comes when I sign in and goes when I sign out
    Given "Starter music" is off
    And "Shuffle" is off
    And I have these songs:
      | song        | from      |
      | First Light | my folder |
    And my Plex server "Attic" has the libraries:
      | library | songs | label          |
      | Music   | 220   | Play on stream |
    When I connect Plex
    Then my library has 221 songs
    When I make the playlist "Friday", with:
      | song        |
      | Tidewater   |
      | Amber       |
      | First Light |
    And I play the playlist "Friday"
    Then viewers can hear "Tidewater"
    When I disconnect Plex
    Then viewers can hear "First Light"
    And nothing is up next
    When I connect Plex
    Then the playlist "Friday" has:
      | song        |
      | Tidewater   |
      | Amber       |
      | First Light |

  @core @music/plex-ends-the-sign-in @music/plex-signed-in-again @music/ended-sign-in-is-not-offline
  Scenario: Plex ends my sign-in, and I sign in again
    Given Plex is connected
    And "Starter music" is off
    And my Plex server "Attic" has the libraries:
      | library          | songs | label          |
      | Music            | 220   | Play on stream |
      | Picks for stream | 30    | Do not stream  |
    When Plex ends my sign-in
    Then I am told "Plex ended this sign-in. That happens after a password change, or when ShowSteward is removed from your Plex account's devices."
    And I can't play "Tidewater", as "Sign in to Plex again to play this."
    And Activity doesn't say 'Plex server "Attic" went offline. Its tracks were skipped.'
    When I connect Plex
    Then my library has 250 songs
    When Plex ends my sign-in
    And I connect Plex with another account
    Then I have no Plex server until I pick one

  @core @music/plex-renewed
  Scenario: The Plex sign-in renews itself
    Given Plex is connected
    And I have these songs:
      | song      | from |
      | Tidewater | Plex |
    And "Tidewater" is playing
    And "Repeat" is set to "this track"
    When 3 days pass
    Then Plex has renewed my sign-in 1 time
    When Plex doesn't answer
    And 3 days pass
    Then viewers can hear "Tidewater"
    When Plex answers again
    And 10 minutes pass
    Then Plex has renewed my sign-in 2 times
    And viewers can hear "Tidewater"
