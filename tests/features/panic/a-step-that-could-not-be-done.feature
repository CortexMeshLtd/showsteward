Feature: A panic step that couldn't be done

  @core @6d/held-runs-steps @9q/try-it-now @9q/chat-steps-signed-in
  Scenario: Trying panic without Twitch, and the chat steps once I have signed in
    Given I am not signed in to Twitch
    And OBS has the scenes:
      | scene         | layout |
      | Gameplay      | Main   |
      | Be right back | Main   |
    And the scene on air is "Gameplay"
    And viewers can hear "Tidewater" at 45
    When I set off panic from "the Studio"
    Then the scene on air is "Be right back"
    And nothing shows on stream
    And viewers hear nothing
    And 4 of 6 steps of panic are done
    And panic's steps say:
      | step                | says                                                                                                              |
      | Followers-only chat | ShowSteward isn't connected to Twitch, so it can't change your chat. You or a mod can do it in Twitch's own chat. |
      | Turn on shield mode | ShowSteward isn't connected to Twitch, so it can't change your chat. You or a mod can do it in Twitch's own chat. |
    When I sign in to Twitch as "Bonesy"
    And I press "Try again"
    Then in my chat, "Followers-only" is on
    And in my chat, "Shield mode" is on
    When I undo panic
    Then the scene on air is "Gameplay"
    And in my chat, "Followers-only" is off
    And in my chat, "Shield mode" is off

  @core @panic/twitch-back-try-again
  Scenario: Twitch can't be reached, and comes back while panic is on
    Given I am signed in to Twitch
    And OBS has the scenes:
      | scene         |
      | Gameplay      |
      | Be right back |
    And Twitch can't be reached
    When I set off panic
    And 5 seconds pass
    Then the scene on air is "Be right back"
    And 4 of 6 steps of panic are done
    When Twitch answers again
    And I press "Try again"
    Then in my chat, "Followers-only" is on
    And in my chat, "Shield mode" is on

  @core @panic/not-allowed-chat-modes
  Scenario: I never let ShowSteward change my chat
    Given I am signed in to Twitch
    And Twitch has not let ShowSteward "Change chat modes"
    And Twitch has not let ShowSteward "Turn shield mode on and off"
    When I set off panic
    Then panic's steps say:
      | step                | says                                                                                |
      | Followers-only chat | Twitch said no: ShowSteward hasn't been allowed to change chat modes yet.           |
      | Turn on shield mode | Twitch said no: ShowSteward hasn't been allowed to turn shield mode on and off yet. |

  @core @panic/obs-closed
  Scenario: OBS is closed when I set off panic
    Given I am signed in to Twitch
    And viewers can hear "Tidewater" at 45
    And OBS is closed
    When I set off panic
    Then 5 of 6 steps of panic are done
    And panic's steps say:
      | step                | says                                                           |
      | Hide the overlay    | Overlay hidden                                                 |
      | The music           | Music muted                                                    |
      | Switch scene        | ShowSteward can't reach OBS. Switch the scene in OBS yourself. |
      | Followers-only chat | Followers-only chat on                                         |
      | Turn on shield mode | Shield mode on                                                 |

  @core @panic/undo-with-obs-closed @panic/not-put-back-remembered
  Scenario: OBS is closed when I undo, and a restart doesn't forget the scene
    Given I am signed in to Twitch
    And OBS has the scenes:
      | scene    |
      | Gameplay |
      | BRB      |
    And the scene on air is "Gameplay"
    When I set off panic
    And OBS closes
    And I undo panic
    Then in my chat, "Followers-only" is off
    And in my chat, "Shield mode" is off
    And panic's steps say:
      | step         | says                                                                                                |
      | Switch scene | ShowSteward can't reach OBS, so you are still on "BRB". Switch in OBS, or try again when it's back. |
    When ShowSteward restarts
    Then only panic's step "Switch scene" isn't put back
    When OBS opens
    And I press "Try again"
    Then the scene on air is "Gameplay"

  @core @panic/scene-picked-for-me
  Scenario Outline: With no scene chosen, panic finds my break scene or says there is none
    Given OBS has the scenes:
      | scene    |
      | Gameplay |
      | <scene>  |
    And the scene on air is "Gameplay"
    When I set off panic
    Then the scene on air is "<on air>"
    And panic's steps say:
      | step         | says   |
      | Switch scene | <says> |

    Examples:
      | scene         | on air        | says                                                                  |
      | Be right back | Be right back | Switched to "Be right back"                                           |
      | BRB           | BRB           | Switched to "BRB"                                                     |
      | Raid          | Gameplay      | No scene has been chosen for this step yet. Choose one in the Studio. |

  @core @panic/chosen-scene-gone @panic/new-scene-needs-try-again
  Scenario: The scene I chose is no longer in OBS, and I choose another
    Given "Switch scene" is set to "Break"
    And OBS has the scenes:
      | scene    |
      | Gameplay |
      | BRB      |
    And the scene on air is "Gameplay"
    When I set off panic
    Then the scene on air is "Gameplay"
    And panic's steps say:
      | step         | says                                                                           |
      | Switch scene | There's no scene called "Break" in OBS any more. Choose another in the Studio. |
    When I set "Switch scene" to "BRB"
    Then the scene on air is "Gameplay"
    When I press "Try again"
    Then the scene on air is "BRB"
    When I set "Switch scene" to "Break"
    And I undo panic
    Then the scene on air is "Gameplay"

  @core @panic/source-or-filter-gone
  Scenario: What two steps of my own need has gone from OBS
    Given OBS has the scenes:
      | scene    |
      | Gameplay |
      | BRB      |
    And the scene on air is "Gameplay"
    And panic has these steps of my own:
      | step                  | for            |
      | Mute an OBS source    | Guest mic      |
      | Turn on an OBS filter | Blur on Webcam |
    When I set off panic
    Then the scene on air is "BRB"
    And panic's steps say:
      | step                  | says                                                                                       |
      | Mute an OBS source    | There's no sound source called "Guest mic" in OBS any more. Choose another in the Studio.  |
      | Turn on an OBS filter | There's no filter called "Blur" on "Webcam" in OBS any more. Choose another in the Studio. |

  @core @panic/another-channel-left-alone
  Scenario: I signed in as another channel meanwhile
    Given I signed in to Twitch as "Bonesy"
    When I set off panic
    Then in my chat, "Shield mode" is on
    When I sign in to Twitch as "OtherStreamer"
    Then I am signed in to Twitch as "OtherStreamer"
    When I undo panic
    Then nothing is sent to Twitch
    And panic's steps say:
      | step                | says                                                                                |
      | Turn on shield mode | The panic button changed this on another channel. Sign in as Bonesy to put it back. |
