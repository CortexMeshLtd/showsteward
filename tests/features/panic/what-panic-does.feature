Feature: What the panic button does

  Background:
    Given I am signed in to Twitch
    And OBS has the scenes:
      | scene         | layout |
      | Gameplay      | Main   |
      | Just chatting | Main   |
      | Be right back | Main   |
    And the scene on air is "Gameplay"

  @core @6d/all-steps-with-twitch
  Scenario: Panic does all six steps, and Undo puts them back however long I wait
    Given viewers can hear "Tidewater" at 45
    And on stream, "Goal bar" is showing
    When I set off panic
    Then nothing shows on stream
    And viewers hear nothing
    And the scene on air is "Be right back"
    And in my chat, "Followers-only" is on
    And in my chat, "Shield mode" is on
    When 3 hours pass
    And I undo panic
    Then on stream, "Goal bar" is showing
    And viewers can hear "Tidewater" at 45
    And the scene on air is "Gameplay"
    And in my chat, "Followers-only" is off
    And in my chat, "Shield mode" is off
    When 10 seconds pass
    Then the panic bar closes

  @core @panic/stops-playing-and-waiting
  Scenario: What panic stopped only plays again when I ask for it
    Given Kettle_Kat's donation alert is playing
    And viewers can hear "For the new mic" read aloud
    And on stream, "Hype burst" is showing
    And SubSam's sub alert is waiting
    When I set off panic
    Then nothing shows on stream
    And viewers hear nothing
    When I undo panic
    Then no alert plays
    When I replay SubSam's sub alert
    Then SubSam's sub alert plays
    When all the alerts have played
    And I replay Kettle_Kat's donation alert
    Then Kettle_Kat's donation alert plays

  @core @panic/steps-dont-wait
  Scenario: A slow Twitch holds nothing up, and still counts when it is late
    Given OBS has the scenes:
      | scene         | sources |
      | Gameplay      | Mic/Aux |
      | Be right back |         |
    And viewers can hear "Tidewater" at 45
    And panic has these steps of my own:
      | step               | for     |
      | Mute an OBS source | Mic/Aux |
    And Twitch takes a while to answer
    When I set off panic, and 1 second passes
    Then the source "Mic/Aux" is muted in OBS
    And the scene on air is "Be right back"
    And nothing shows on stream
    And viewers hear nothing
    When 5 seconds pass
    Then panic's steps say:
      | step                | says                                   |
      | Followers-only chat | Twitch didn't answer within 5 seconds. |
      | Turn on shield mode | Twitch didn't answer within 5 seconds. |
    When Twitch answers again
    Then panic's steps say:
      | step                | says                   |
      | Followers-only chat | Followers-only chat on |
      | Turn on shield mode | Shield mode on         |

  @core @panic/late-step-after-undo
  Scenario: Undo in a hurry leaves nothing behind
    Given on stream, "Goal bar" is showing
    When I set off panic, and undo it before the scene has changed
    Then on stream, "Goal bar" is showing
    And nothing changes in OBS
    When Twitch takes a while to answer
    And I set off panic
    And 5 seconds pass
    And I undo panic
    And Twitch answers again
    Then in my chat, "Shield mode" is off
    And in my chat, "Followers-only" is off

  @core @panic/pressed-again-during-undo @6d/panic-scene-gone
  Scenario: Panic again before Undo has finished
    When I set off panic
    And OBS closes
    And Twitch takes a while to answer
    And I undo panic, and set it off again before that is done
    Then panic is on
    When OBS opens
    And Twitch answers again
    Then in my chat, "Followers-only" is on
    When I undo panic
    Then the scene on air is "Gameplay"
    And in my chat, "Followers-only" is off
    And in my chat, "Shield mode" is off

  @core @panic/music-pause-instead
  Scenario Outline: The music is muted or paused, as I chose, and comes back
    Given "The music" is set to "<choice>"
    And viewers can hear "Tidewater" at 45
    When I set off panic
    Then viewers hear nothing
    And <the music>
    When 1 minute passes
    And I undo panic
    Then viewers can hear "Tidewater" at 45
    And "Tidewater" has played on for <meanwhile>

    Examples:
      | choice   | the music           | meanwhile |
      | Mute it  | the music is at 0   | 1 minute  |
      | Pause it | the music is paused | 0 minutes |

  @core @panic/already-so-stays-so
  Scenario: A chat mode that was on before, or may have been, is left on
    Given in my chat, "Followers-only" is on
    And Twitch doesn't say whether "Shield mode" is on
    When I set off panic
    Then in my chat, "Shield mode" is on
    When I undo panic
    Then in my chat, "Followers-only" is on
    And in my chat, "Shield mode" is on
    And panic's steps say:
      | step                | says                                                             |
      | Followers-only chat | Followers-only chat was already on                               |
      | Turn on shield mode | Shield mode: left on, as it isn't known whether it was on before |

  @core @6d/undo-leaves-later-changes
  Scenario Outline: What was changed since panic is left as it is now
    Given it is "21:04"
    And viewers can hear "Tidewater" at 45
    When I set off panic
    And I switch to the scene "Just chatting" from "<where>"
    And I turn the music up to 30
    And 2 minutes pass
    And ModMina turns off "Shield mode" in my chat
    Then the scene on air is "Just chatting"
    When I undo panic
    Then the scene on air is "Just chatting"
    And the music is at 30
    And in my chat, "Shield mode" is off
    And panic's steps say:
      | step                | says                                                     |
      | The music           | Music: left at 30, as it was changed since               |
      | Switch scene        | Scene: left on "Just chatting", as you switched since    |
      | Turn on shield mode | Shield mode: left off, as ModMina turned it off at 21:06 |

    Examples:
      | where         |
      | OBS           |
      | the dashboard |
      | my deck       |
      | a hotkey      |

  @core @panic/rules-cant-undo-it
  Scenario Outline: A rule can't undo panic
    Given I have the rule "Raid", with:
      | what         | is                |
      | When it runs | Somebody raids me |
      | Step         | <step>            |
    When I set off panic
    And OtherStreamer raids me with 42 viewers
    Then the rule "Raid" leaves out "<step>"
    And Activity says "The panic button is on, so this was left as it is."

    Examples:
      | step                 |
      | Switch the scene     |
      | Show a source in OBS |
      | Hide a source in OBS |
      | Change a filter      |
      | Unmute my microphone |
      | Start the music      |
      | Turn the music up    |
      | Turn shield mode off |

  @core @panic/listed-in-activity
  Scenario Outline: Activity says where panic was pressed, and pressing it again in a hurry never undoes it
    When I set off panic from "<where>"
    Then Activity says "Panic button pressed <words>: 6 steps done"
    When I set off panic from "<where>"
    Then panic is on
    And Activity says "Panic button pressed" 1 time
    And nothing changes in OBS
    And nothing is sent to Twitch

    Examples:
      | where         | words            |
      | the dashboard | on the dashboard |
      | the Studio    | in the Studio    |
      | a hotkey      | with a hotkey    |
      | my deck       | on a deck        |
      | the tray menu | in the tray menu |

  @core @6d/hotkey-pressed-twice
  Scenario: The panic hotkey needs two presses within 2 seconds, and Undo can have its own
    Given I have a hotkey for "Undo the panic button"
    When I press the hotkey for "Set off the panic button"
    And 2 seconds pass
    And I press the hotkey for "Set off the panic button"
    Then panic is off
    When I press the hotkey for "Set off the panic button"
    Then panic is on
    And the scene on air is "Be right back"
    When I press the hotkey for "Undo the panic button"
    Then panic is off
    And the scene on air is "Gameplay"

  @core @6d/details-and-put-back
  Scenario: Things put back one at a time, until panic is over
    Given on stream, "Goal bar" is showing
    And viewers can hear "Tidewater" at 45
    When I set off panic
    And I put back "Hide the overlay" on its own
    Then on stream, "Goal bar" is showing
    And viewers hear nothing
    And panic is on
    When I put back everything but "Switch scene"
    Then viewers can hear "Tidewater" at 45
    And panic is on
    When I put back "Switch scene" on its own
    Then the scene on air is "Gameplay"
    And panic is off
    And Activity says "Panic is over: every step was put back"

  @by-hand @to-build @panic/seen-on-real-twitch
  Scenario: A real Twitch channel shows panic's chat steps
    Given I am not live
    When I set off panic
    Then Twitch's own chat page says followers-only chat and shield mode are on
    When I undo panic
    Then both are off again on Twitch's own chat page
